<?php
/**
 * Зависимости задач: «сначала A, потом B» (шаг 9.6; ТЗ, 3.14, 11.12).
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

// phpcs:disable WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.PreparedSQL.NotPrepared -- своя таблица, имя из Schema::table(), списки id приведены к int.

/**
 * Связь между двумя задачами или подзадачами, в том числе разных проектов. Только для владелицы.
 * Циклы запрещены; связь удаляется вместе с задачей; архивная задача в блоке не показывается и ждать не заставляет.
 */
final class Links {

	public const PER_SIDE   = 50;
	public const DIRECTIONS = array( 'before', 'after' );

	/**
	 * Состояние блока «Карта зависимостей» задачи: что стоит до неё, что после, сколько неготовых впереди.
	 *
	 * @param int $node_id Задача или подзадача.
	 * @return array{node_id:int,before:list<array<string,mixed>>,after:list<array<string,mixed>>,waiting:int}
	 */
	public static function for_node( int $node_id ): array {
		global $wpdb;
		$table = Schema::table( 'links' );
		$rows  = $wpdb->get_results( $wpdb->prepare( "SELECT id, before_id, after_id FROM $table WHERE before_id = %d OR after_id = %d ORDER BY id", $node_id, $node_id ), ARRAY_A );
		$rows  = $rows ? $rows : array();

		$others = array();
		foreach ( $rows as $row ) {
			$others[] = (int) $row['before_id'] === $node_id ? (int) $row['after_id'] : (int) $row['before_id'];
		}
		$shapes = self::shapes( $others );

		$out = array(
			'node_id' => $node_id,
			'before'  => array(),
			'after'   => array(),
			'waiting' => 0,
		);
		foreach ( $rows as $row ) {
			$is_after = (int) $row['before_id'] === $node_id;
			$other    = $is_after ? (int) $row['after_id'] : (int) $row['before_id'];
			if ( ! isset( $shapes[ $other ] ) ) {
				continue;
			}
			$out[ $is_after ? 'after' : 'before' ][] = $shapes[ $other ];
			if ( ! $is_after && 'done' !== $shapes[ $other ]['status'] ) {
				++$out['waiting'];
			}
		}
		return $out;
	}

	/**
	 * Добавляет связь. Повтор существующей связи ничего не меняет.
	 *
	 * @param int    $node_id   Текущая задача.
	 * @param int    $other_id  Другая задача.
	 * @param string $direction `before` — другая стоит до текущей, `after` — после.
	 * @return array<string,mixed>|\WP_Error Состояние блока с ключом `created`.
	 */
	public static function add( int $node_id, int $other_id, string $direction ) {
		if ( ! in_array( $direction, self::DIRECTIONS, true ) ) {
			return Db::bad( 'office_bad_link', 'Направление связи: before или after.' );
		}
		if ( $node_id === $other_id ) {
			return Db::bad( 'office_bad_link', 'Задачу нельзя связать с ней самой.' );
		}
		$node  = Nodes::row( $node_id );
		$other = Nodes::row( $other_id );
		if ( ! $node ) {
			return Rest\Base::not_found( 'Задача не найдена. Обнови страницу.' );
		}
		if ( ! $other ) {
			return Rest\Base::not_found( 'Той задачи нет. Обнови страницу.' );
		}
		if ( $node['depth'] < 2 || $other['depth'] < 2 ) {
			return Db::bad( 'office_bad_link', 'Зависимости есть у задач и подзадач, не у проектов и направлений.' );
		}
		if ( Nodes::is_hidden( $node ) ) {
			return Db::conflict( 'office_archived', 'Задача в архиве. Сначала верни.' );
		}
		if ( Nodes::is_hidden( $other ) ) {
			return Db::conflict( 'office_archived', 'Та задача в архиве. Сначала верни её.' );
		}

		$first  = 'before' === $direction ? $other_id : $node_id;
		$second = 'before' === $direction ? $node_id : $other_id;

		global $wpdb;
		$table = Schema::table( 'links' );
		$exist = (int) $wpdb->get_var( $wpdb->prepare( "SELECT COUNT(*) FROM $table WHERE before_id = %d AND after_id = %d", $first, $second ) );
		if ( $exist ) {
			return self::for_node( $node_id ) + array( 'created' => false );
		}
		if ( self::reaches( $second, $first ) ) {
			return Db::conflict(
				'office_link_cycle',
				'before' === $direction
					? sprintf( 'Так получится круг: «%s» уже стоит после этой задачи, прямо или через другие задачи.', $other['title'] )
					: sprintf( 'Так получится круг: «%s» уже стоит перед этой задачей, прямо или через другие задачи.', $other['title'] )
			);
		}
		// Лимит считается у обеих задач: у текущей — связи этой стороны, у другой — противоположной.
		$mine         = 'before' === $direction ? 'after_id' : 'before_id';
		$theirs       = 'before' === $direction ? 'before_id' : 'after_id';
		$count_mine   = (int) $wpdb->get_var( $wpdb->prepare( "SELECT COUNT(*) FROM $table WHERE $mine = %d", $node_id ) );
		$count_theirs = (int) $wpdb->get_var( $wpdb->prepare( "SELECT COUNT(*) FROM $table WHERE $theirs = %d", $other_id ) );
		if ( $count_mine >= self::PER_SIDE || $count_theirs >= self::PER_SIDE ) {
			return Db::conflict( 'office_too_many', sprintf( 'У задачи не больше %d связей в одну сторону.', self::PER_SIDE ) );
		}
		$ok = $wpdb->insert(
			$table,
			array(
				'before_id'  => $first,
				'after_id'   => $second,
				'created_at' => Schema::now(),
			),
			array( '%d', '%d', '%s' )
		);
		if ( ! $ok ) {
			return Rest\Base::db_error();
		}
		return self::for_node( $node_id ) + array( 'created' => true );
	}

	/**
	 * Снимает связь между двумя задачами, в какую бы сторону она ни стояла.
	 *
	 * @param int $node_id  Текущая задача.
	 * @param int $other_id Другая задача.
	 * @return array<string,mixed>|\WP_Error Состояние блока.
	 */
	public static function remove( int $node_id, int $other_id ) {
		global $wpdb;
		$table   = Schema::table( 'links' );
		$deleted = $wpdb->query( $wpdb->prepare( "DELETE FROM $table WHERE (before_id = %d AND after_id = %d) OR (before_id = %d AND after_id = %d)", $node_id, $other_id, $other_id, $node_id ) );
		if ( false === $deleted ) {
			return Rest\Base::db_error();
		}
		if ( 0 === $deleted ) {
			return Rest\Base::not_found( 'Такой связи нет. Обнови страницу.' );
		}
		return self::for_node( $node_id );
	}

	/**
	 * Связи удаляемых задач, с обеих сторон. Внутри транзакции.
	 *
	 * @param int[] $node_ids Узлы.
	 * @throws Db_Failure Если запрос не выполнился.
	 */
	public static function delete_for_nodes( array $node_ids ): void {
		if ( ! $node_ids ) {
			return;
		}
		$ids = Db::ids( $node_ids );
		global $wpdb;
		Db::ok( $wpdb->query( 'DELETE FROM ' . Schema::table( 'links' ) . " WHERE before_id IN ($ids) OR after_id IN ($ids)" ) );
	}

	/**
	 * Доходит ли цепочка «потом» от одной задачи до другой. Архивные задачи в цепочке считаются: иначе возврат из архива замкнул бы круг.
	 *
	 * @param int $from Откуда.
	 * @param int $to   Куда.
	 */
	private static function reaches( int $from, int $to ): bool {
		global $wpdb;
		$table = Schema::table( 'links' );
		$seen  = array( $from => true );
		$wave  = array( $from );
		while ( $wave ) {
			$next = array_map( 'intval', (array) $wpdb->get_col( "SELECT DISTINCT after_id FROM $table WHERE before_id IN (" . Db::ids( $wave ) . ')' ) );
			$wave = array();
			foreach ( $next as $id ) {
				if ( $id === $to ) {
					return true;
				}
				if ( ! isset( $seen[ $id ] ) ) {
					$seen[ $id ] = true;
					$wave[]      = $id;
				}
			}
		}
		return false;
	}

	/**
	 * Карточки видимых задач: название, статус, проект. Архивные (сами или через предка) и удалённые пропускаются.
	 *
	 * @param int[] $ids Задачи.
	 * @return array<int,array<string,mixed>>
	 */
	private static function shapes( array $ids ): array {
		$ids = array_values( array_unique( $ids ) );
		if ( ! $ids ) {
			return array();
		}
		$maps     = array();
		$projects = array();
		$out      = array();
		foreach ( $ids as $id ) {
			$row = Nodes::row( $id );
			if ( ! $row ) {
				continue;
			}
			$pid = $row['project_id'];
			if ( ! isset( $maps[ $pid ] ) ) {
				$maps[ $pid ]     = Nodes::project_rows( $pid );
				$projects[ $pid ] = Nodes::row( $pid );
			}
			if ( Nodes::is_hidden( $row, $maps[ $pid ] ) ) {
				continue;
			}
			$out[ $id ] = array(
				'id'            => $id,
				'title'         => $row['title'],
				'status'        => in_array( $row['status'], Projects::STATUSES, true ) ? $row['status'] : 'none',
				'kind'          => $row['depth'] > 2 ? 'subtask' : 'task',
				'url'           => Nodes::url( $row ),
				'project_id'    => $pid,
				'project_title' => $projects[ $pid ]['title'] ?? '',
			);
		}
		return $out;
	}
}
