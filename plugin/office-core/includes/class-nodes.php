<?php
/**
 * Узлы дерева: проект, направление, задача, подзадача.
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

// phpcs:disable WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- свои таблицы, имена из Schema::table(), списки id приведены к int.

/**
 * Создание, правка, перенос, архив и удаление узлов. Тип узла — глубина (ТЗ, 3.1).
 */
final class Nodes {

	public const TITLE_MAX = 255;
	public const FLAGS     = array( 'important', 'urgent' );
	public const MAX_DEPTH = 32;

	private const COLS = 'id, project_id, parent_id, depth, title, status, flag, group_id, position, is_archived, archived_at, created_at, updated_at';

	/**
	 * Строка узла из базы.
	 *
	 * @param int $id Узел.
	 * @return array<string,mixed>|null
	 */
	public static function row( int $id ): ?array {
		global $wpdb;
		$nodes = Schema::table( 'nodes' );
		$cols  = self::COLS;
		$row   = $wpdb->get_row( $wpdb->prepare( "SELECT $cols FROM $nodes WHERE id = %d", $id ), ARRAY_A );
		return $row ? self::cast( $row ) : null;
	}

	/**
	 * Узел в виде ответа API.
	 *
	 * @param int $id Узел.
	 * @return array<string,mixed>|null
	 */
	public static function get( int $id ): ?array {
		$row = self::row( $id );
		return $row ? self::shape( $row ) : null;
	}

	/**
	 * Все узлы проекта, включая архивные, по id.
	 *
	 * @param int $project_id Проект.
	 * @return array<int,array<string,mixed>>
	 */
	public static function project_rows( int $project_id ): array {
		global $wpdb;
		$nodes = Schema::table( 'nodes' );
		$cols  = self::COLS;
		$rows  = $wpdb->get_results(
			$wpdb->prepare( "SELECT $cols FROM $nodes WHERE project_id = %d ORDER BY depth, position, id", $project_id ),
			ARRAY_A
		);
		$out   = array();
		foreach ( $rows ? $rows : array() as $row ) {
			$row               = self::cast( $row );
			$out[ $row['id'] ] = $row;
		}
		return $out;
	}

	/**
	 * Предки узла от корня проекта до родителя.
	 *
	 * @param int                                 $id  Узел.
	 * @param array<int,array<string,mixed>>|null $map Узлы проекта, если уже загружены.
	 * @return list<array<string,mixed>>
	 */
	public static function ancestors( int $id, ?array $map = null ): array {
		$row = $map[ $id ] ?? self::row( $id );
		if ( ! $row ) {
			return array();
		}
		$map  = $map ?? self::project_rows( $row['project_id'] );
		$out  = array();
		$seen = array();
		$cur  = $row['parent_id'];
		while ( $cur && isset( $map[ $cur ] ) && ! isset( $seen[ $cur ] ) ) {
			$seen[ $cur ] = true;
			array_unshift( $out, $map[ $cur ] );
			$cur = $map[ $cur ]['parent_id'];
		}
		return $out;
	}

	/**
	 * Ближайший архивный предок или null.
	 *
	 * @param int                                 $id  Узел.
	 * @param array<int,array<string,mixed>>|null $map Узлы проекта.
	 * @return array<string,mixed>|null
	 */
	public static function archived_ancestor( int $id, ?array $map = null ): ?array {
		foreach ( array_reverse( self::ancestors( $id, $map ) ) as $node ) {
			if ( $node['is_archived'] ) {
				return $node;
			}
		}
		return null;
	}

	/**
	 * Скрыт ли узел: сам в архиве или внутри архивного.
	 *
	 * @param array<string,mixed>                 $row Узел.
	 * @param array<int,array<string,mixed>>|null $map Узлы проекта.
	 */
	public static function is_hidden( array $row, ?array $map = null ): bool {
		return $row['is_archived'] || null !== self::archived_ancestor( $row['id'], $map );
	}

	/**
	 * Новый узел в конце списка соседей. Задача и подзадача — «Без статуса».
	 *
	 * @param int    $parent_id Родитель.
	 * @param string $title     Проверенное название.
	 * @param int    $user_id   Автор.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function create( int $parent_id, string $title, int $user_id ) {
		$parent = self::row( $parent_id );
		if ( ! $parent ) {
			return Rest\Base::not_found( 'Родитель не найден. Обнови страницу.' );
		}
		if ( self::is_hidden( $parent ) ) {
			return self::conflict( 'office_archived', 'Место в архиве. Сначала верни его.' );
		}
		$depth = $parent['depth'] + 1;
		if ( $depth > self::MAX_DEPTH ) {
			return self::bad( 'office_too_deep', 'Слишком глубокая вложенность.' );
		}

		global $wpdb;
		$nodes = Schema::table( 'nodes' );
		$now   = Schema::now();

		return self::transaction(
			static function () use ( $wpdb, $nodes, $now, $parent, $depth, $title, $user_id ) {
				$position = (int) $wpdb->get_var( $wpdb->prepare( "SELECT COALESCE(MAX(position), 0) FROM $nodes WHERE parent_id = %d", $parent['id'] ) ) + 1;

				$data    = array(
					'project_id'  => $parent['project_id'],
					'parent_id'   => $parent['id'],
					'depth'       => $depth,
					'title'       => $title,
					'position'    => $position,
					'is_archived' => 0,
					'created_by'  => $user_id,
					'created_at'  => $now,
					'updated_at'  => $now,
				);
				$formats = array( '%d', '%d', '%d', '%s', '%d', '%d', '%d', '%s', '%s' );
				if ( $depth >= 2 ) {
					$data['status'] = 'none';
					$formats[]      = '%s';
				}

				self::ok( $wpdb->insert( $nodes, $data, $formats ) );
				$id = (int) $wpdb->insert_id;
				self::touch( $parent['project_id'] );
				return self::get( $id );
			}
		);
	}

	/**
	 * Правка полей. Статус и метка — только у задач и подзадач, группа — только у проекта.
	 *
	 * @param int                 $id     Узел.
	 * @param array<string,mixed> $fields title, status, flag ('none' — без метки), group_id; уже проверены схемой.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function update( int $id, array $fields ) {
		$node = self::row( $id );
		if ( ! $node ) {
			return Rest\Base::not_found( 'Не найдено. Обнови страницу.' );
		}
		if ( self::is_hidden( $node ) ) {
			return self::conflict( 'office_archived', 'Это в архиве. Сначала верни.' );
		}

		$data    = array();
		$formats = array();

		if ( isset( $fields['title'] ) ) {
			$data['title'] = $fields['title'];
			$formats[]     = '%s';
		}
		if ( isset( $fields['status'] ) || isset( $fields['flag'] ) ) {
			if ( $node['depth'] < 2 ) {
				return self::bad( 'office_no_status', 'Статус и метка есть только у задач и подзадач.' );
			}
			if ( isset( $fields['status'] ) ) {
				$data['status'] = $fields['status'];
				$formats[]      = '%s';
			}
			if ( isset( $fields['flag'] ) ) {
				$data['flag'] = 'none' === $fields['flag'] ? null : $fields['flag'];
				$formats[]    = '%s';
			}
		}
		if ( isset( $fields['group_id'] ) ) {
			if ( 0 !== $node['depth'] ) {
				return self::bad( 'office_no_group', 'Группа есть только у проекта.' );
			}
			if ( ! Groups::exists( (int) $fields['group_id'] ) ) {
				return self::bad( 'office_bad_group', 'Такой группы нет. Обнови страницу.' );
			}
			$data['group_id'] = (int) $fields['group_id'];
			$formats[]        = '%d';
		}
		if ( ! $data ) {
			return self::bad( 'office_nothing', 'Нечего сохранять.' );
		}

		global $wpdb;
		$data['updated_at'] = Schema::now();
		$formats[]          = '%s';

		if ( false === $wpdb->update( Schema::table( 'nodes' ), $data, array( 'id' => $id ), $formats, array( '%d' ) ) ) {
			return Rest\Base::db_error();
		}
		self::touch( $node['project_id'] );
		return self::get( $id ) ?? Rest\Base::db_error();
	}

	/**
	 * Перенос и порядок. Направление — только под проект, задача — под направление или задачу.
	 * Узел встаёт перед соседом $before_id или в конец. При смене проекта пересчитываются
	 * project_id и depth у всего поддерева, а также project_id его заметок и файлов.
	 *
	 * @param int      $id        Узел.
	 * @param int      $parent_id Новый родитель.
	 * @param int|null $before_id Сосед, перед которым встать; null — в конец.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function move( int $id, int $parent_id, ?int $before_id ) {
		$node = self::row( $id );
		if ( ! $node ) {
			return Rest\Base::not_found( 'Не найдено. Обнови страницу.' );
		}
		if ( 0 === $node['depth'] ) {
			return self::bad( 'office_bad_move', 'Проект не переносится.' );
		}
		$old_map = self::project_rows( $node['project_id'] );
		if ( self::is_hidden( $node, $old_map ) ) {
			return self::conflict( 'office_archived', 'Это в архиве. Сначала верни.' );
		}

		$parent = self::row( $parent_id );
		if ( ! $parent ) {
			return Rest\Base::not_found( 'Место назначения не найдено. Обнови страницу.' );
		}
		$new_map = $parent['project_id'] === $node['project_id'] ? $old_map : self::project_rows( $parent['project_id'] );
		if ( self::is_hidden( $parent, $new_map ) ) {
			return self::conflict( 'office_archived', 'Место назначения в архиве.' );
		}
		if ( 1 === $node['depth'] && 0 !== $parent['depth'] ) {
			return self::bad( 'office_bad_move', 'Направление может лежать только в проекте.' );
		}
		if ( $node['depth'] >= 2 && $parent['depth'] < 1 ) {
			return self::bad( 'office_bad_move', 'Задача лежит в направлении или в другой задаче.' );
		}

		$subtree = self::subtree_ids( $id, $old_map );
		if ( in_array( $parent_id, $subtree, true ) ) {
			return self::bad( 'office_bad_move', 'Нельзя перенести внутрь самого себя.' );
		}

		$delta     = $parent['depth'] + 1 - $node['depth'];
		$max_depth = max( array_map( static fn( $sid ) => $old_map[ $sid ]['depth'], $subtree ) );
		if ( $max_depth + $delta > self::MAX_DEPTH ) {
			return self::bad( 'office_too_deep', 'Слишком глубокая вложенность.' );
		}

		$siblings = array_values(
			array_filter(
				$new_map,
				static fn( $n ) => $n['parent_id'] === $parent_id && $n['id'] !== $id
			)
		);
		usort( $siblings, array( self::class, 'by_position' ) );
		$order = array_column( $siblings, 'id' );

		if ( null !== $before_id ) {
			$at = array_search( $before_id, $order, true );
			if ( false === $at ) {
				return self::conflict( 'office_stale', 'Порядок устарел. Обнови страницу.' );
			}
			array_splice( $order, (int) $at, 0, array( $id ) );
		} else {
			$order[] = $id;
		}

		global $wpdb;
		$nodes     = Schema::table( 'nodes' );
		$old_pid   = $node['project_id'];
		$new_pid   = $parent['project_id'];
		$positions = array_column( $siblings, 'position', 'id' );
		$ids_sql   = self::ids_sql( $subtree );
		$now       = Schema::now();

		return self::transaction(
			static function () use ( $wpdb, $nodes, $id, $parent_id, $order, $positions, $ids_sql, $delta, $old_pid, $new_pid, $now ) {
				if ( 0 !== $delta || $old_pid !== $new_pid ) {
					self::ok( $wpdb->query( $wpdb->prepare( "UPDATE $nodes SET project_id = %d, depth = depth + %d WHERE id IN ($ids_sql)", $new_pid, $delta ) ) );
				}
				if ( $old_pid !== $new_pid ) {
					foreach ( array( 'notes', 'files' ) as $table ) {
						$name = Schema::table( $table );
						self::ok( $wpdb->query( $wpdb->prepare( "UPDATE $name SET project_id = %d WHERE node_id IN ($ids_sql)", $new_pid ) ) );
					}
				}
				self::ok(
					$wpdb->update(
						$nodes,
						array(
							'parent_id'  => $parent_id,
							'updated_at' => $now,
						),
						array( 'id' => $id ),
						array( '%d', '%s' ),
						array( '%d' )
					)
				);

				foreach ( $order as $i => $sid ) {
					if ( ( $positions[ $sid ] ?? null ) !== $i + 1 ) {
						self::ok( $wpdb->update( $nodes, array( 'position' => $i + 1 ), array( 'id' => $sid ), array( '%d' ), array( '%d' ) ) );
					}
				}

				self::touch( $old_pid, $new_pid );
				return self::get( $id );
			}
		);
	}

	/**
	 * В архив. Потомки свой флаг не меняют и скрываются вместе с узлом.
	 *
	 * @param int $id Узел.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function archive( int $id ) {
		$node = self::row( $id );
		if ( ! $node ) {
			return Rest\Base::not_found( 'Не найдено. Обнови страницу.' );
		}
		if ( self::is_hidden( $node ) ) {
			return self::conflict( 'office_archived', 'Уже в архиве.' );
		}
		return self::set_archived( $node, true );
	}

	/**
	 * Возврат из архива. Внутри архивного предка — отказ: узел остался бы невидимым.
	 *
	 * @param int $id Узел.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function restore( int $id ) {
		$node = self::row( $id );
		if ( ! $node ) {
			return Rest\Base::not_found( 'Не найдено. Обнови страницу.' );
		}
		if ( ! $node['is_archived'] ) {
			return self::conflict( 'office_not_archived', 'Это не в архиве.' );
		}
		$blocker = self::archived_ancestor( $id );
		if ( $blocker ) {
			return self::conflict( 'office_archived_parent', sprintf( 'Сначала верни «%s»: оно тоже в архиве.', $blocker['title'] ) );
		}
		return self::set_archived( $node, false );
	}

	/**
	 * Удаление навсегда, только из архива. Каскадом: поддерево, заметки, чек-листы с пунктами,
	 * записи файлов; у проекта ещё карточки сводной и участники. Одной транзакцией.
	 * Проект удаляется, только если $confirm совпадает с его названием.
	 *
	 * @param int    $id      Узел.
	 * @param string $confirm Название проекта, набранное для подтверждения.
	 * @return array{deleted:bool,id:int,nodes:int}|\WP_Error
	 */
	public static function delete( int $id, string $confirm = '' ) {
		$node = self::row( $id );
		if ( ! $node ) {
			return Rest\Base::not_found( 'Не найдено. Обнови страницу.' );
		}
		if ( ! $node['is_archived'] ) {
			return self::conflict( 'office_not_archived', 'Удалить можно только из архива.' );
		}
		if ( 0 === $node['depth'] && $confirm !== $node['title'] ) {
			return self::bad( 'office_confirm', 'Название проекта не совпадает.' );
		}

		global $wpdb;
		$map     = self::project_rows( $node['project_id'] );
		$subtree = self::subtree_ids( $id, $map );
		$ids_sql = self::ids_sql( $subtree );
		$t       = array(
			'nodes'   => Schema::table( 'nodes' ),
			'notes'   => Schema::table( 'notes' ),
			'lists'   => Schema::table( 'checklists' ),
			'items'   => Schema::table( 'checklist_items' ),
			'files'   => Schema::table( 'files' ),
			'members' => Schema::table( 'project_members' ),
			'revs'    => Schema::table( 'note_revisions' ),
		);

		$result = self::transaction(
			static function () use ( $wpdb, $t, $node, $id, $subtree, $ids_sql ) {
				$is_project = 0 === $node['depth'];
				$note_sql   = "SELECT id FROM {$t['notes']} WHERE node_id IN ($ids_sql)" . ( $is_project ? $wpdb->prepare( ' OR project_id = %d', $id ) : '' );
				$file_sql   = "SELECT id, token FROM {$t['files']} WHERE node_id IN ($ids_sql) OR note_id IN ($note_sql)" . ( $is_project ? $wpdb->prepare( ' OR project_id = %d', $id ) : '' );

				$note_ids = array_map( 'intval', $wpdb->get_col( $note_sql ) );
				$list_ids = array_map( 'intval', $wpdb->get_col( "SELECT id FROM {$t['lists']} WHERE node_id IN ($ids_sql)" ) );
				$files    = $wpdb->get_results( $file_sql, ARRAY_A );
				$tokens   = array_column( $files ? $files : array(), 'token' );

				if ( $list_ids ) {
					$lists_sql = self::ids_sql( $list_ids );
					self::ok( $wpdb->query( "DELETE FROM {$t['items']} WHERE checklist_id IN ($lists_sql)" ) );
				}
				if ( $note_ids ) {
					$notes_sql = self::ids_sql( $note_ids );
					self::ok( $wpdb->query( "UPDATE {$t['items']} SET note_id = NULL WHERE note_id IN ($notes_sql)" ) );
					self::ok( $wpdb->query( "DELETE FROM {$t['revs']} WHERE note_id IN ($notes_sql)" ) );
					self::ok( $wpdb->query( "DELETE FROM {$t['notes']} WHERE id IN ($notes_sql)" ) );
				}
				if ( $files ) {
					self::ok( $wpdb->query( 'DELETE FROM ' . $t['files'] . ' WHERE id IN (' . self::ids_sql( array_column( $files, 'id' ) ) . ')' ) );
				}
				self::ok( $wpdb->query( "DELETE FROM {$t['lists']} WHERE node_id IN ($ids_sql)" ) );

				if ( $is_project ) {
					self::ok( $wpdb->query( $wpdb->prepare( "DELETE FROM {$t['members']} WHERE project_id = %d", $id ) ) );
				}

				self::ok( $wpdb->query( "DELETE FROM {$t['nodes']} WHERE id IN ($ids_sql)" ) );

				if ( ! $is_project ) {
					self::touch( $node['project_id'] );
				}
				return array(
					'deleted' => true,
					'id'      => $id,
					'nodes'   => count( $subtree ),
					'tokens'  => $tokens,
				);
			}
		);

		if ( is_wp_error( $result ) ) {
			return $result;
		}
		// Файлы с диска удаляются после фиксации транзакции (DECISIONS № 133).
		Files::unlink_tokens( $result['tokens'] );
		unset( $result['tokens'] );
		return $result;
	}

	/**
	 * Активное дерево проекта: направления, в них задачи и подзадачи. Узлы внутри архивных не попадают.
	 * У задач — прогресс чек-листов и счётчик подзадач, у направлений — счётчик задач.
	 *
	 * @param int $project_id Проект.
	 * @return list<array<string,mixed>> Направления.
	 */
	public static function tree( int $project_id ): array {
		$map  = self::project_rows( $project_id );
		$root = $map[ $project_id ] ?? null;
		if ( ! $root || 0 !== $root['depth'] ) {
			return array();
		}
		return self::build_branch( $map, $project_id );
	}

	/**
	 * Активные дети узла с той же разметкой счётчиков, что в tree(). Для экрана задачи.
	 *
	 * @param int $id Узел.
	 * @return list<array<string,mixed>>
	 */
	public static function branch( int $id ): array {
		$row = self::row( $id );
		return $row ? self::build_branch( self::project_rows( $row['project_id'] ), $id ) : array();
	}

	/**
	 * Строит активное поддерево под $parent_id.
	 *
	 * @param array<int,array<string,mixed>> $map       Узлы проекта.
	 * @param int                            $parent_id Родитель.
	 * @return list<array<string,mixed>>
	 */
	private static function build_branch( array $map, int $parent_id ): array {
		$project_id = (int) ( $map[ $parent_id ]['project_id'] ?? 0 );
		$checks     = self::checklist_counts( $project_id );

		$children = array();
		foreach ( $map as $row ) {
			if ( ! $row['is_archived'] && null !== $row['parent_id'] ) {
				$children[ $row['parent_id'] ][] = $row;
			}
		}
		foreach ( $children as &$list ) {
			usort( $list, array( self::class, 'by_position' ) );
		}
		unset( $list );

		$build = static function ( array $row ) use ( &$build, $children, $checks ): array {
			$node  = self::shape( $row );
			$kids  = array_map( $build, $children[ $row['id'] ] ?? array() );
			$done  = count( array_filter( $kids, static fn( $k ) => 'done' === $k['status'] ) );
			$check = $checks[ $row['id'] ] ?? array( 0, 0 );
			$node += array(
				'checklist' => array(
					'done'  => $check[0],
					'total' => $check[1],
				),
				'subtasks'  => array(
					'done'  => $done,
					'total' => count( $kids ),
				),
				'children'  => $kids,
			);
			return $node;
		};

		return array_map( $build, $children[ $parent_id ] ?? array() );
	}

	/**
	 * Архив: узлы с флагом архива в доступных пользователю проектах, сверху последние.
	 * У каждого путь, число направлений и задач внутри и архивный предок, если он есть.
	 *
	 * @param int $user_id Пользователь.
	 * @return list<array<string,mixed>>
	 */
	public static function archived( int $user_id ): array {
		global $wpdb;
		$nodes   = Schema::table( 'nodes' );
		$project = $wpdb->get_col( "SELECT DISTINCT project_id FROM $nodes WHERE is_archived = 1" );

		$out = array();
		foreach ( array_map( 'intval', $project ? $project : array() ) as $pid ) {
			if ( ! office_can_read_project( $user_id, $pid ) ) {
				continue;
			}
			$map = self::project_rows( $pid );
			foreach ( $map as $row ) {
				if ( ! $row['is_archived'] ) {
					continue;
				}
				$ancestors = self::ancestors( $row['id'], $map );
				$blocker   = null;
				foreach ( array_reverse( $ancestors ) as $a ) {
					if ( $a['is_archived'] ) {
						$blocker = array(
							'id'    => $a['id'],
							'title' => $a['title'],
						);
						break;
					}
				}
				$item         = self::shape( $row );
				$item['path'] = array_map(
					static fn( $a ) => array(
						'id'    => $a['id'],
						'title' => $a['title'],
						'depth' => $a['depth'],
					),
					$ancestors
				);
				$inside       = array( 0, 0 );
				foreach ( self::subtree_ids( $row['id'], $map ) as $sid ) {
					if ( $sid !== $row['id'] ) {
						++$inside[ 1 === $map[ $sid ]['depth'] ? 0 : 1 ];
					}
				}
				$item['inside']  = array(
					'directions' => $inside[0],
					'tasks'      => $inside[1],
				);
				$item['blocked'] = $blocker;
				$out[]           = $item;
			}
		}

		usort(
			$out,
			static fn( $a, $b ) => array( $b['archived_at'], $b['id'] ) <=> array( $a['archived_at'], $a['id'] )
		);
		return $out;
	}

	/**
	 * Время последнего изменения внутри проектов.
	 *
	 * @param int ...$project_ids Проекты.
	 */
	public static function touch( int ...$project_ids ): void {
		$project_ids = array_unique( array_filter( $project_ids ) );
		if ( ! $project_ids ) {
			return;
		}
		global $wpdb;
		$nodes = Schema::table( 'nodes' );
		$in    = self::ids_sql( $project_ids );
		$wpdb->query( $wpdb->prepare( "UPDATE $nodes SET activity_at = %s WHERE depth = 0 AND id IN ($in)", Schema::now() ) );
	}

	/**
	 * Адрес узла: проект и задача — свой экран, направление — секция на экране проекта.
	 *
	 * @param array<string,mixed> $row Узел.
	 */
	public static function url( array $row ): string {
		return match ( true ) {
			0 === $row['depth'] => Projects::url( $row['id'] ),
			1 === $row['depth'] => Projects::url( $row['project_id'] ) . '#d' . $row['id'],
			default             => home_url( '/task/' . $row['id'] . '/' ),
		};
	}

	/**
	 * Узел для ответа API.
	 *
	 * @param array<string,mixed> $row Строка после cast().
	 * @return array<string,mixed>
	 */
	public static function shape( array $row ): array {
		$task = $row['depth'] >= 2;
		$out  = array(
			'id'          => $row['id'],
			'project_id'  => $row['project_id'],
			'parent_id'   => $row['parent_id'],
			'depth'       => $row['depth'],
			'title'       => $row['title'],
			'status'      => $task ? ( in_array( $row['status'], Projects::STATUSES, true ) ? $row['status'] : 'none' ) : null,
			'flag'        => $task ? ( in_array( $row['flag'], self::FLAGS, true ) ? $row['flag'] : 'none' ) : null,
			'position'    => $row['position'],
			'archived'    => $row['is_archived'],
			'archived_at' => self::iso( $row['archived_at'] ),
			'created_at'  => self::iso( $row['created_at'] ),
			'updated_at'  => self::iso( $row['updated_at'] ),
			'url'         => self::url( $row ),
		);
		if ( 0 === $row['depth'] ) {
			$out['group_id'] = $row['group_id'];
		}
		return $out;
	}

	/**
	 * Id узла и всех его потомков.
	 *
	 * @param int                            $id  Узел.
	 * @param array<int,array<string,mixed>> $map Узлы проекта.
	 * @return list<int>
	 */
	private static function subtree_ids( int $id, array $map ): array {
		$children = array();
		foreach ( $map as $row ) {
			if ( null !== $row['parent_id'] ) {
				$children[ $row['parent_id'] ][] = $row['id'];
			}
		}
		$out   = array();
		$queue = array( $id );
		while ( $queue ) {
			$cur = array_shift( $queue );
			if ( isset( $out[ $cur ] ) ) {
				continue;
			}
			$out[ $cur ] = $cur;
			array_push( $queue, ...( $children[ $cur ] ?? array() ) );
		}
		return array_values( $out );
	}

	/**
	 * Прогресс чек-листов по узлам проекта: [готово, всего].
	 *
	 * @param int $project_id Проект.
	 * @return array<int,array{0:int,1:int}>
	 */
	private static function checklist_counts( int $project_id ): array {
		global $wpdb;
		$nodes = Schema::table( 'nodes' );
		$lists = Schema::table( 'checklists' );
		$items = Schema::table( 'checklist_items' );
		$rows  = $wpdb->get_results(
			$wpdb->prepare(
				"SELECT c.node_id, COUNT(i.id) AS total, COALESCE(SUM(i.is_done), 0) AS done
				FROM $lists c
				JOIN $nodes n ON n.id = c.node_id
				JOIN $items i ON i.checklist_id = c.id
				WHERE n.project_id = %d
				GROUP BY c.node_id",
				$project_id
			),
			ARRAY_A
		);
		$out   = array();
		foreach ( $rows ? $rows : array() as $row ) {
			$out[ (int) $row['node_id'] ] = array( (int) $row['done'], (int) $row['total'] );
		}
		return $out;
	}

	/**
	 * Ставит или снимает флаг архива.
	 *
	 * @param array<string,mixed> $node     Узел.
	 * @param bool                $archived В архив или из архива.
	 * @return array<string,mixed>|\WP_Error
	 */
	private static function set_archived( array $node, bool $archived ) {
		global $wpdb;
		$now = Schema::now();
		$ok  = $wpdb->update(
			Schema::table( 'nodes' ),
			array(
				'is_archived' => $archived ? 1 : 0,
				'archived_at' => $archived ? $now : null,
				'updated_at'  => $now,
			),
			array( 'id' => $node['id'] ),
			array( '%d', '%s', '%s' ),
			array( '%d' )
		);
		if ( false === $ok ) {
			return Rest\Base::db_error();
		}
		self::touch( $node['project_id'] );
		return self::get( $node['id'] ) ?? Rest\Base::db_error();
	}

	/**
	 * Выполняет работу в транзакции. Ошибка запроса откатывает всё.
	 *
	 * @param callable $work Работа; бросает Db_Failure при ошибке запроса.
	 * @return mixed|\WP_Error
	 */
	private static function transaction( callable $work ) {
		return Db::transaction( $work );
	}

	/**
	 * Проверка результата запроса внутри транзакции.
	 *
	 * @param mixed $result Ответ $wpdb.
	 * @throws Db_Failure Если запрос не выполнился.
	 */
	private static function ok( $result ): void {
		if ( false === $result ) {
			throw new Db_Failure();
		}
	}

	/**
	 * Список id для IN (): только целые числа.
	 *
	 * @param int[] $ids Id.
	 */
	private static function ids_sql( array $ids ): string {
		$ids = array_map( 'intval', $ids );
		return $ids ? implode( ',', $ids ) : '0';
	}

	/**
	 * Порядок соседей: position, затем id.
	 *
	 * @param array<string,mixed> $a Узел.
	 * @param array<string,mixed> $b Узел.
	 */
	private static function by_position( array $a, array $b ): int {
		return array( $a['position'], $a['id'] ) <=> array( $b['position'], $b['id'] );
	}

	/**
	 * Типы полей строки.
	 *
	 * @param array<string,mixed> $row Строка из базы.
	 * @return array<string,mixed>
	 */
	private static function cast( array $row ): array {
		foreach ( array( 'id', 'project_id', 'depth', 'position' ) as $key ) {
			$row[ $key ] = (int) $row[ $key ];
		}
		foreach ( array( 'parent_id', 'group_id' ) as $key ) {
			$row[ $key ] = null === $row[ $key ] ? null : (int) $row[ $key ];
		}
		$row['title']       = (string) $row['title'];
		$row['is_archived'] = (bool) (int) $row['is_archived'];
		return $row;
	}

	/**
	 * DATETIME в UTC → ISO 8601.
	 *
	 * @param string|null $value Значение из базы.
	 */
	private static function iso( ?string $value ): ?string {
		return $value ? str_replace( ' ', 'T', $value ) . 'Z' : null;
	}

	/**
	 * Ошибка 400.
	 *
	 * @param string $code    Код.
	 * @param string $message Сообщение.
	 */
	private static function bad( string $code, string $message ): \WP_Error {
		return new \WP_Error( $code, $message, array( 'status' => 400 ) );
	}

	/**
	 * Ошибка 409.
	 *
	 * @param string $code    Код.
	 * @param string $message Сообщение.
	 */
	private static function conflict( string $code, string $message ): \WP_Error {
		return new \WP_Error( $code, $message, array( 'status' => 409 ) );
	}
}
