<?php
/**
 * Канбан проекта: колонки по статусам, карточка — задача под направлением.
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

// phpcs:disable WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- свои таблицы, имена из Schema::table().

/**
 * Состав доски и перенос карточек. Порядок в колонке — закреплённые первыми, затем `board_position`, при равенстве порядок дерева (ТЗ, 3.1).
 */
final class Board {

	/**
	 * Доска проекта: четыре колонки по порядку статусов, направления для фильтра.
	 * Подзадачи карточками не выводятся, задачи архивных направлений и архивные задачи не попадают.
	 *
	 * @param int $project_id Проект.
	 * @return array{project_id:int,total:int,directions:list<array<string,mixed>>,columns:list<array<string,mixed>>}
	 */
	public static function get( int $project_id ): array {
		global $wpdb;
		$nodes = Schema::table( 'nodes' );
		$rows  = $wpdb->get_results(
			$wpdb->prepare( "SELECT id, board_position FROM $nodes WHERE project_id = %d AND depth = 2 AND is_archived = 0", $project_id ),
			ARRAY_A
		);
		$order = array();
		foreach ( $rows ? $rows : array() as $row ) {
			$order[ (int) $row['id'] ] = (int) $row['board_position'];
		}

		$columns    = array_fill_keys( Projects::STATUSES, array() );
		$directions = array();
		$total      = 0;
		foreach ( Nodes::tree( $project_id ) as $dir ) {
			$directions[] = array(
				'id'    => $dir['id'],
				'title' => $dir['title'],
				'tasks' => count( $dir['children'] ),
			) + ( empty( $dir['implicit'] ) ? array() : array( 'implicit' => true ) );
			foreach ( $dir['children'] as $task ) {
				++$total;
				$columns[ $task['status'] ][] = array(
					'id'             => $task['id'],
					'title'          => $task['title'],
					'status'         => $task['status'],
					'flag'           => $task['flag'],
					'pinned'         => ! empty( $task['pinned'] ),
					'direction'      => array(
						'id'    => $dir['id'],
						'title' => $dir['title'],
					),
					'checklist'      => $task['checklist'],
					'subtasks'       => $task['subtasks'],
					'board_position' => $order[ $task['id'] ] ?? 0,
					'url'            => $task['url'],
				) + ( office_can_manage() ? array(
					'due_on'        => $task['due_on'] ?? null,
					'estimate_min'  => $task['estimate_min'] ?? null,
					'client_hidden' => ! empty( $task['client_closed'] ),
				) : array() );
			}
		}

		$out = array();
		foreach ( $columns as $status => $cards ) {
			// Закреплённые первыми; сортировка устойчива: при равенстве остаётся порядок дерева.
			usort( $cards, static fn( $a, $b ) => array( $b['pinned'], $a['board_position'] ) <=> array( $a['pinned'], $b['board_position'] ) );
			$out[] = array(
				'status' => $status,
				'cards'  => $cards,
			);
		}

		return array(
			'project_id' => $project_id,
			'total'      => $total,
			'directions' => $directions,
			'columns'    => $out,
		);
	}

	/**
	 * Перенос карточки: статус и место в колонке. Целевая колонка нумеруется заново подряд.
	 * Ответ: узел и порядок целевой колонки (id).
	 *
	 * @param int      $id        Задача (глубина 2).
	 * @param string   $status    Статус целевой колонки.
	 * @param int|null $before_id Карточка, перед которой встать; null — в конец.
	 * @return array{node:array<string,mixed>,column:list<int>}|\WP_Error
	 */
	public static function move( int $id, string $status, ?int $before_id ) {
		$node = Nodes::row( $id );
		if ( ! $node ) {
			return Rest\Base::not_found( 'Не найдено. Обнови страницу.' );
		}
		if ( 2 !== $node['depth'] ) {
			return Db::bad( 'office_not_card', 'На доске только задачи: подзадачи и направления карточками не бывают.' );
		}
		if ( ! in_array( $status, Projects::STATUSES, true ) ) {
			return Db::bad( 'office_bad_status', 'Такого статуса нет.' );
		}
		if ( Nodes::is_hidden( $node ) ) {
			return Db::conflict( 'office_archived', 'Это в архиве. Сначала верни.' );
		}

		$board     = self::get( $node['project_id'] );
		$positions = array();
		$order     = array();
		$pinned    = 0;
		foreach ( $board['columns'] as $column ) {
			foreach ( $column['cards'] as $card ) {
				$positions[ $card['id'] ] = $card['board_position'];
				if ( $column['status'] === $status && $card['id'] !== $id ) {
					$order[] = $card['id'];
					$pinned += $card['pinned'] ? 1 : 0;
				}
			}
		}

		if ( null !== $before_id ) {
			$at = array_search( $before_id, $order, true );
			if ( false === $at ) {
				return Db::conflict( 'office_stale', 'Порядок устарел. Обнови страницу.' );
			}
			$at = (int) $at;
		} else {
			$at = count( $order );
		}
		// Закреплённые остаются выше: через границу карточку не перенести, её сажают у границы.
		$at = ! empty( $node['is_pinned'] ) ? min( $at, $pinned ) : max( $at, $pinned );
		array_splice( $order, $at, 0, array( $id ) );

		global $wpdb;
		$nodes   = Schema::table( 'nodes' );
		$now     = Schema::now();
		$changed = ( $node['status'] ?? 'none' ) !== $status;
		$place   = $changed ? Nodes::status_position( $node, $status ) : null;

		$result = Db::transaction(
			static function () use ( $wpdb, $nodes, $id, $status, $order, $positions, $now, $changed, $node, $place ) {
				if ( $changed ) {
					$fields  = array(
						'status'     => $status,
						'updated_at' => $now,
					);
					$formats = array( '%s', '%s' );
					if ( null !== $place ) {
						$fields['position'] = $place;
						$formats[]          = '%d';
					}
					Db::ok( $wpdb->update( $nodes, $fields, array( 'id' => $id ), $formats, array( '%d' ) ) );
				}
				foreach ( $order as $i => $sid ) {
					if ( ( $positions[ $sid ] ?? null ) !== $i + 1 ) {
						Db::ok( $wpdb->update( $nodes, array( 'board_position' => $i + 1 ), array( 'id' => $sid ), array( '%d' ), array( '%d' ) ) );
					}
				}
				Nodes::touch( $node['project_id'] );
				return Nodes::get( $id );
			}
		);

		if ( ! is_wp_error( $result ) && $changed && 'done' === $status ) {
			Blocks::close_target( 'node', $id );
		}

		return is_wp_error( $result ) ? $result : array(
			'node'   => $result,
			'column' => $order,
		);
	}
}
