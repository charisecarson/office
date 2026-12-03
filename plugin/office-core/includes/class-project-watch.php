<?php
/**
 * «Проекты ждут» и «Проекты стоят» в окне статистики недели (шаг 10.7; ТЗ, 11.10).
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

// phpcs:disable WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.PreparedSQL.NotPrepared -- свои таблицы, имена из Schema::table(), списки id приведены к int.

/**
 * Состояние проектов на сегодня, а не на просматриваемую неделю. Смотрятся проекты не в архиве и без «не показывать
 * в календаре». Задача считается, если она не «Готово» и не в архиве (сама или внутри архивной ветки).
 */
final class Project_Watch {

	public const IDLE_DAYS = 14;
	public const MATERIAL  = array(
		'waiting' => 'Ждём',
		'replace' => 'Нужна замена',
	);

	/**
	 * Проекты, которые ждут (материал или незавершённая задача впереди по зависимостям) и которые стоят.
	 *
	 * @param int $user_id Пользователь: его блоки решают, есть ли у проекта план на сегодня и позже.
	 * @return array{today:string,idle_days:int,waiting:list<array<string,mixed>>,stale:list<array<string,mixed>>}
	 */
	public static function state( int $user_id ): array {
		$today    = Calendar::today();
		$projects = array_values( array_filter( Projects::visible( $user_id ), static fn( $p ) => ! $p['calendar_off'] ) );
		$out      = array(
			'today'     => $today,
			'idle_days' => self::IDLE_DAYS,
			'waiting'   => array(),
			'stale'     => array(),
		);
		if ( ! $projects ) {
			return $out;
		}

		$ids       = array_column( $projects, 'id' );
		$materials = self::materials( $ids );
		$open      = self::open_nodes( $user_id, $today );
		$maps      = array();

		foreach ( $projects as $p ) {
			$map   = Nodes::project_rows( $p['id'] );
			$live  = array();
			$tasks = array();
			foreach ( $map as $row ) {
				if ( Nodes::is_hidden( $row, $map ) ) {
					continue;
				}
				$live[ $row['id'] ] = $row;
				if ( $row['depth'] >= 2 && 'done' !== $row['status'] ) {
					$tasks[ $row['id'] ] = $row;
				}
			}
			$maps[ $p['id'] ] = $map;

			$reasons = array();
			foreach ( $materials[ $p['id'] ] ?? array() as $m ) {
				$reasons[] = array(
					'kind' => 'material',
					'text' => self::MATERIAL[ $m['state'] ] . ': ' . $m['title'],
					'url'  => $p['url'],
				);
			}
			foreach ( self::blockers( $tasks, $maps ) as $pair ) {
				[ $task, $before, $other ] = $pair;
				$reasons[]                 = array(
					'kind' => 'task',
					'text' => '«' . $task['title'] . '» ждёт «' . $before['title'] . '»' . ( $other ? ' (' . $other . ')' : '' ),
					'url'  => Nodes::url( $task ),
				);
			}
			if ( $reasons ) {
				$out['waiting'][] = array(
					'id'      => $p['id'],
					'title'   => $p['title'],
					'url'     => $p['url'],
					'reasons' => $reasons,
				);
			}

			if ( ! $tasks || array_intersect_key( $open, $live ) ) {
				continue;
			}
			$moved = self::day_of( $p['activity_at'] ?? $p['created_at'] );
			$days  = null === $moved ? self::IDLE_DAYS : Calendar::num( $today ) - Calendar::num( $moved );
			if ( $days >= self::IDLE_DAYS ) {
				$out['stale'][] = array(
					'id'    => $p['id'],
					'title' => $p['title'],
					'url'   => $p['url'],
					'days'  => $days,
					'tasks' => count( $tasks ),
				);
			}
		}

		usort( $out['stale'], static fn( $a, $b ) => array( $b['days'], $a['id'] ) <=> array( $a['days'], $b['id'] ) );
		return $out;
	}

	/**
	 * Материалы в состоянии «Ждём» и «Нужна замена» по проектам, в порядке блока «Сбор материалов».
	 *
	 * @param int[] $project_ids Проекты.
	 * @return array<int,list<array{title:string,state:string}>>
	 */
	private static function materials( array $project_ids ): array {
		global $wpdb;
		$table = Schema::table( 'materials' );
		$rows  = $wpdb->get_results(
			"SELECT project_id, title, state FROM $table WHERE state IN ('waiting', 'replace') AND project_id IN (" . Db::ids( $project_ids ) . ') ORDER BY position, id',
			ARRAY_A
		);
		$out   = array();
		foreach ( $rows ? $rows : array() as $row ) {
			$out[ (int) $row['project_id'] ][] = array(
				'title' => (string) $row['title'],
				'state' => (string) $row['state'],
			);
		}
		return $out;
	}

	/**
	 * Задачи проекта, перед которыми по зависимостям стоит незавершённая задача (в том числе из другого проекта).
	 * Архивная задача ждать не заставляет (ТЗ, 3.14).
	 *
	 * @param array<int,array<string,mixed>>      $tasks Незавершённые задачи проекта.
	 * @param array<int,array<int,array<string,mixed>>> $maps  Узлы уже загруженных проектов, дополняется.
	 * @return list<array{0:array<string,mixed>,1:array<string,mixed>,2:string}> Задача, что перед ней, проект того, если другой.
	 */
	private static function blockers( array $tasks, array &$maps ): array {
		if ( ! $tasks ) {
			return array();
		}
		global $wpdb;
		$links = Schema::table( 'links' );
		$nodes = Schema::table( 'nodes' );
		$rows  = $wpdb->get_results(
			"SELECT l.after_id, l.before_id, n.project_id FROM $links l JOIN $nodes n ON n.id = l.before_id WHERE l.after_id IN (" . Db::ids( array_keys( $tasks ) ) . ') ORDER BY l.id',
			ARRAY_A
		);
		$out   = array();
		foreach ( $rows ? $rows : array() as $row ) {
			$pid          = (int) $row['project_id'];
			$maps[ $pid ] = $maps[ $pid ] ?? Nodes::project_rows( $pid );
			$before       = $maps[ $pid ][ (int) $row['before_id'] ] ?? null;
			$project      = $maps[ $pid ][ $pid ] ?? null;
			if ( ! $before || ! $project || 'done' === $before['status'] || $project['is_archived'] || Nodes::is_hidden( $before, $maps[ $pid ] ) ) {
				continue;
			}
			$task  = $tasks[ (int) $row['after_id'] ];
			$out[] = array( $task, $before, $pid === $task['project_id'] ? '' : $project['title'] );
		}
		return $out;
	}

	/**
	 * Узлы, у которых есть блок пользователя на сегодня или позже (повтор с будущими днями, многодневный, ещё
	 * не закончившийся, обычный без отметки).
	 *
	 * @param int    $user_id Пользователь.
	 * @param string $today   Сегодня.
	 * @return array<int,true>
	 */
	private static function open_nodes( int $user_id, string $today ): array {
		global $wpdb;
		$blocks = Schema::table( 'blocks' );
		$rows   = $wpdb->get_results( $wpdb->prepare( 'SELECT ' . Blocks::COLS . " FROM $blocks WHERE user_id = %d AND node_id IS NOT NULL", $user_id ), ARRAY_A );
		$out    = array();
		foreach ( array_map( array( Blocks::class, 'cast' ), $rows ? $rows : array() ) as $row ) {
			if ( Blocks::is_open( $row, $today ) ) {
				$out[ (int) $row['node_id'] ] = true;
			}
		}
		return $out;
	}

	/**
	 * День в часовом поясе сайта из времени UTC в ISO 8601.
	 *
	 * @param string|null $iso Время.
	 */
	private static function day_of( ?string $iso ): ?string {
		$time = $iso ? strtotime( $iso ) : false;
		return false === $time ? null : wp_date( 'Y-m-d', $time );
	}
}
