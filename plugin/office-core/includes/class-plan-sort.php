<?php
/**
 * Мастер «Определить приоритеты»: строки разбора — проекты и дела (шаг 10.6, ТЗ 11.5).
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

// phpcs:disable WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.PreparedSQL.NotPrepared -- свои таблицы, имена из Schema::table(), списки id приведены к int.

/**
 * Строка разбора хранится в таблицах плана (DECISIONS № 431): дело — `plan_items` без `node_id`, проект — `plan_items.node_id`,
 * выбранные задачи проекта — `plan_steps.node_id`. Строка в разборе, пока у неё есть сектор; пустой сектор — дело вне разбора.
 * Мастер меняет сектор и порядок строк, набор задач, сроки и оценки, создаёт новые задачи; метки, статусы и блоки календаря
 * не трогает (кроме блоков удалённого дела).
 */
final class Plan_Sort {

	public const ROWS_MAX  = 15;
	public const TASKS_MAX = 15;
	private const META     = 'office_plan_sorted';
	private const META_REV = 'office_plan_sort_rev';
	private const META_CLR = 'office_plan_sort_cleared';

	/**
	 * Что нужно мастеру: прежние несделанные строки, проекты с задачами, дата прошлого разбора.
	 *
	 * @param int $user_id Пользователь.
	 * @return array<string,mixed>
	 */
	public static function state( int $user_id ): array {
		$projects = self::projects( $user_id );
		$by       = array_column( $projects, null, 'id' );

		$rows = array();
		foreach ( self::sort_rows( $user_id ) as $row ) {
			if ( null === $row['node_id'] ) {
				$rows[] = array(
					'id'           => $row['id'],
					'kind'         => 'item',
					'title'        => $row['title'],
					'sector'       => $row['sector'],
					'due_on'       => $row['due_on'],
					'estimate_min' => $row['estimate_min'],
					'steps'        => $row['steps'],
				);
				continue;
			}
			$project = $by[ $row['node_id'] ] ?? null;
			if ( ! $project ) {
				continue; // Проект в архиве, удалён или убран из календаря: строка из разбора выпадает.
			}
			$open   = array_column( $project['tasks'], 'id' );
			$rows[] = array(
				'id'     => $row['id'],
				'kind'   => 'project',
				'title'  => $project['title'],
				'sector' => $row['sector'],
				'node'   => $project['id'],
				'tasks'  => array_values( array_intersect( $row['tasks'], $open ) ),
			);
		}

		$sorted = get_user_meta( $user_id, self::META, true );
		return array(
			'today'     => Calendar::today(),
			'sorted_on' => is_string( $sorted ) && Calendar::date( $sorted ) ? $sorted : null,
			'rows'      => $rows,
			'projects'  => $projects,
			'limits'    => array(
				'rows'  => self::ROWS_MAX,
				'title' => Plan::TITLE_MAX,
				'step'  => Plan::STEP_MAX,
				'steps' => Plan::STEPS_MAX,
			),
		);
	}

	/**
	 * Место строк разбора в «Не распределено»: номер по порядку мастера и сектор; у проекта — выбранные задачи.
	 *
	 * @param int $user_id Пользователь.
	 * @return array{items:array<int,array<string,mixed>>,projects:array<int,array<string,mixed>>}
	 */
	public static function ranks( int $user_id ): array {
		$out = array(
			'items'    => array(),
			'projects' => array(),
		);
		if ( self::is_cleared( $user_id ) ) {
			return $out;
		}
		foreach ( self::sort_rows( $user_id ) as $rank => $row ) {
			if ( null === $row['node_id'] ) {
				$out['items'][ $row['id'] ] = array(
					'rank'   => $rank,
					'sector' => $row['sector'],
				);
			} else {
				$out['projects'][ $row['node_id'] ] = array(
					'rank'   => $rank,
					'sector' => $row['sector'],
					'picked' => $row['tasks'],
				);
			}
		}
		return $out;
	}

	/**
	 * Результат мастера скрыт в календаре: отметка «очищено» относится к последнему сохранению мастера.
	 *
	 * @param int $user_id Пользователь.
	 */
	public static function is_cleared( int $user_id ): bool {
		$cleared = get_user_meta( $user_id, self::META_CLR, true );
		return '' !== $cleared && (string) $cleared === (string) (int) get_user_meta( $user_id, self::META_REV, true );
	}

	/**
	 * Скрыть или вернуть результат мастера. Данные разбора не меняются.
	 *
	 * @param int  $user_id Пользователь.
	 * @param bool $cleared Скрыть.
	 */
	public static function set_cleared( int $user_id, bool $cleared ): bool {
		if ( $cleared ) {
			update_user_meta( $user_id, self::META_CLR, (string) (int) get_user_meta( $user_id, self::META_REV, true ) );
		} else {
			delete_user_meta( $user_id, self::META_CLR );
		}
		return self::is_cleared( $user_id );
	}

	/**
	 * Несделанные строки разбора по порядку.
	 *
	 * @param int $user_id Пользователь.
	 * @return list<array<string,mixed>>
	 */
	private static function sort_rows( int $user_id ): array {
		global $wpdb;
		$items = Schema::table( 'plan_items' );
		$steps = Schema::table( 'plan_steps' );
		$rows  = $wpdb->get_results( $wpdb->prepare( "SELECT id, node_id, title, sector, due_on, estimate_min FROM $items WHERE user_id = %d AND is_done = 0 AND sector <> '' ORDER BY position, id", $user_id ), ARRAY_A );
		if ( ! $rows ) {
			return array();
		}
		$by   = array();
		$list = $wpdb->get_results( 'SELECT item_id, node_id, text FROM ' . $steps . ' WHERE item_id IN (' . Db::ids( array_column( $rows, 'id' ) ) . ') ORDER BY position, id', ARRAY_A );
		foreach ( $list ? $list : array() as $step ) {
			$by[ (int) $step['item_id'] ][] = $step;
		}
		$out = array();
		foreach ( $rows as $row ) {
			$id    = (int) $row['id'];
			$node  = null === $row['node_id'] ? null : (int) $row['node_id'];
			$own   = $by[ $id ] ?? array();
			$out[] = array(
				'id'           => $id,
				'node_id'      => $node,
				'title'        => (string) $row['title'],
				'sector'       => in_array( $row['sector'], Plan::SECTORS, true ) ? $row['sector'] : 'plan',
				'due_on'       => empty( $row['due_on'] ) ? null : (string) $row['due_on'],
				'estimate_min' => null === $row['estimate_min'] ? null : (int) $row['estimate_min'],
				'steps'        => null === $node ? array_values( array_map( static fn( $s ) => (string) $s['text'], array_filter( $own, static fn( $s ) => null === $s['node_id'] ) ) ) : array(),
				'tasks'        => null === $node ? array() : array_values( array_map( 'intval', array_filter( array_column( $own, 'node_id' ) ) ) ),
			);
		}
		return $out;
	}

	/**
	 * Проекты для мастера: не в архиве, не `calendar_off`; задачи и подзадачи не «Готово», без архивных веток.
	 *
	 * @param int $user_id Пользователь.
	 * @return list<array<string,mixed>>
	 */
	private static function projects( int $user_id ): array {
		$out = array();
		foreach ( Projects::visible( $user_id ) as $p ) {
			if ( $p['calendar_off'] ) {
				continue;
			}
			$map      = Nodes::project_rows( $p['id'] );
			$children = array();
			foreach ( $map as $row ) {
				if ( null !== $row['parent_id'] && ! $row['is_archived'] ) {
					$children[ $row['parent_id'] ][] = $row;
				}
			}
			$tasks = array();
			$walk  = static function ( int $parent ) use ( &$walk, &$tasks, $children ): void {
				$list = $children[ $parent ] ?? array();
				usort( $list, static fn( $a, $b ) => array( $a['position'], $a['id'] ) <=> array( $b['position'], $b['id'] ) );
				foreach ( $list as $row ) {
					if ( $row['depth'] >= 2 && 'done' !== $row['status'] ) {
						$tasks[] = array(
							'id'           => $row['id'],
							'title'        => $row['title'],
							'depth'        => $row['depth'],
							'status'       => in_array( $row['status'], Projects::STATUSES, true ) ? $row['status'] : 'none',
							'flag'         => in_array( $row['flag'], Nodes::FLAGS, true ) ? $row['flag'] : 'none',
							'due_on'       => $row['due_on'],
							'estimate_min' => $row['estimate_min'],
						);
					}
					$walk( $row['id'] );
				}
			};
			$walk( $p['id'] );
			$out[] = array(
				'id'      => $p['id'],
				'title'   => $p['title'],
				'url'     => $p['url'],
				'due_on'  => $p['due_on'],
				'can_add' => null !== self::first_direction( $children, $p['id'] ),
				'tasks'   => $tasks,
			);
		}
		return $out;
	}

	/**
	 * Задачи и подзадачи, которые мастер и раскладка могут брать: проекты не в архиве и без `calendar_off`, задачи не
	 * «Готово» и без архивных веток.
	 *
	 * @param int $user_id Пользователь.
	 * @return array<int,true>
	 */
	public static function open_task_ids( int $user_id ): array {
		$out = array();
		foreach ( self::projects( $user_id ) as $p ) {
			foreach ( $p['tasks'] as $t ) {
				$out[ (int) $t['id'] ] = true;
			}
		}
		return $out;
	}

	/**
	 * Первое не архивное направление проекта — туда встают новые задачи из мастера.
	 *
	 * @param array<int,list<array<string,mixed>>> $children Не архивные дети по родителю.
	 * @param int                                  $project  Проект.
	 * @return array<string,mixed>|null
	 */
	private static function first_direction( array $children, int $project ): ?array {
		$list = $children[ $project ] ?? array();
		usort( $list, static fn( $a, $b ) => array( $a['position'], $a['id'] ) <=> array( $b['position'], $b['id'] ) );
		return $list[0] ?? null;
	}

	/**
	 * Сохранение разбора одной транзакцией.
	 *
	 * @param int   $user_id Пользователь.
	 * @param mixed $rows    Строки в итоговом порядке.
	 * @param mixed $remove  Снятые на первом экране дела: удаляются вместе с блоками.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function save( int $user_id, mixed $rows, mixed $remove ) {
		if ( ! is_array( $rows ) || ! $rows || count( $rows ) > self::ROWS_MAX || ! array_is_list( $rows ) ) {
			return Db::bad( 'office_bad_sort', sprintf( 'В разборе от 1 до %d строк.', self::ROWS_MAX ) );
		}
		$remove = is_array( $remove ) ? array_values( array_unique( array_map( 'intval', $remove ) ) ) : array();
		if ( count( $remove ) > Plan::MAX_ITEMS || in_array( 0, $remove, true ) ) {
			return Db::bad( 'office_bad_sort', 'Список удаляемых дел неверен.' );
		}

		$projects = array_column( self::projects( $user_id ), null, 'id' );
		$clean    = array();
		$seen     = array(
			'item'    => array(),
			'project' => array(),
		);
		foreach ( $rows as $entry ) {
			$row = self::clean_row( is_array( $entry ) ? $entry : array(), $projects );
			if ( is_wp_error( $row ) ) {
				return $row;
			}
			$key = 'project' === $row['kind'] ? $row['project'] : $row['id'];
			if ( $key && isset( $seen[ $row['kind'] ][ $key ] ) ) {
				return Db::bad( 'office_bad_sort', 'Строка разбора повторяется.' );
			}
			if ( $key ) {
				$seen[ $row['kind'] ][ $key ] = true;
			}
			$clean[] = $row;
		}
		if ( array_intersect( $remove, array_keys( $seen['item'] ) ) ) {
			return Db::bad( 'office_bad_sort', 'Дело нельзя одновременно оставить и удалить.' );
		}

		global $wpdb;
		$items = Schema::table( 'plan_items' );
		$steps = Schema::table( 'plan_steps' );
		$nodes = Schema::table( 'nodes' );

		$result = Db::transaction(
			static function () use ( $wpdb, $items, $steps, $nodes, $user_id, $clean, $remove, $projects ) {
				$all = $wpdb->get_results( $wpdb->prepare( "SELECT id, node_id, sector, is_done FROM $items WHERE user_id = %d FOR UPDATE", $user_id ), ARRAY_A );
				$own = array();
				$pro = array();
				foreach ( $all ? $all : array() as $r ) {
					if ( null === $r['node_id'] ) {
						$own[ (int) $r['id'] ] = $r;
					} else {
						$pro[ (int) $r['node_id'] ] = (int) $r['id'];
					}
				}
				foreach ( array_merge( $remove, array_filter( array_column( $clean, 'id' ) ) ) as $id ) {
					if ( ! isset( $own[ $id ] ) || (int) $own[ $id ]['is_done'] ) {
						return Db::conflict( 'office_stale', 'Дела изменились на другом устройстве. Начни разбор заново.' );
					}
				}
				$fresh = count( array_filter( $clean, static fn( $r ) => 'item' === $r['kind'] && ! $r['id'] ) )
					+ count( array_filter( $clean, static fn( $r ) => 'project' === $r['kind'] && ! isset( $pro[ $r['project'] ] ) ) );
				if ( count( (array) $all ) - count( $remove ) + $fresh > Plan::MAX_ITEMS ) {
					return Db::conflict( 'office_too_many', sprintf( 'В плане не больше %d дел. Убери выполненные.', Plan::MAX_ITEMS ) );
				}

				if ( $remove ) {
					$list = Db::ids( $remove );
					Blocks::delete_for( 'item_id', $remove );
					Db::ok( $wpdb->query( "DELETE FROM $steps WHERE item_id IN ($list)" ) );
					Db::ok( $wpdb->query( "DELETE FROM $items WHERE id IN ($list)" ) );
				}

				// Прежние строки, которых нет в новом разборе: проект уходит из разбора, дело остаётся вне разбора.
				$kept_projects = array_column( array_filter( $clean, static fn( $r ) => 'project' === $r['kind'] ), 'project' );
				$gone          = array_diff_key( $pro, array_flip( $kept_projects ) );
				if ( $gone ) {
					$list = Db::ids( array_values( $gone ) );
					Db::ok( $wpdb->query( "DELETE FROM $steps WHERE item_id IN ($list)" ) );
					Db::ok( $wpdb->query( "DELETE FROM $items WHERE id IN ($list)" ) );
				}
				$kept_items = array_filter( array_column( $clean, 'id' ) );
				Db::ok( $wpdb->query( $wpdb->prepare( "UPDATE $items SET sector = '' WHERE user_id = %d AND node_id IS NULL AND is_done = 0 AND id NOT IN (" . Db::ids( $kept_items ) . ')', $user_id ) ) );

				$pos = 1 + (int) $wpdb->get_var( $wpdb->prepare( "SELECT COALESCE(MAX(position), 0) FROM $items WHERE user_id = %d", $user_id ) );
				$now = Schema::now();
				foreach ( $clean as $row ) {
					if ( 'item' === $row['kind'] ) {
						self::save_item( $row, $user_id, $pos++, $now );
						continue;
					}
					$project = $projects[ $row['project'] ];
					$tasks   = $row['tasks'];
					foreach ( $row['new_tasks'] as $task ) {
						$parent = Nodes::row( (int) $row['direction'] );
						if ( ! $parent || $parent['is_archived'] ) {
							return Db::conflict( 'office_stale', 'Направление проекта изменилось. Обнови страницу.' );
						}
						$id      = Nodes::insert_child( $parent, $task['title'], $user_id );
						$tasks[] = array(
							'id'       => $id,
							'estimate' => $task['estimate'],
							'set'      => null !== $task['estimate'],
						);
					}
					foreach ( $tasks as $task ) {
						if ( $task['set'] ) {
							// Оценка правкой не считается: updated_at и активность проекта не меняются (ТЗ, 11.2).
							Db::ok( $wpdb->update( $nodes, array( 'estimate_min' => $task['estimate'] ), array( 'id' => $task['id'] ), array( '%d' ), array( '%d' ) ) );
						}
					}
					if ( $row['due_set'] ) {
						Db::ok( $wpdb->update( $nodes, array( 'due_on' => $row['due_on'] ), array( 'id' => $row['project'] ), array( '%s' ), array( '%d' ) ) );
					}
					$data = array(
						'title'    => Text::length( $project['title'] ) > Plan::TITLE_MAX ? mb_substr( $project['title'], 0, Plan::TITLE_MAX ) : $project['title'],
						'sector'   => $row['sector'],
						'position' => $pos++,
					);
					if ( isset( $pro[ $row['project'] ] ) ) {
						$item_id = $pro[ $row['project'] ];
						Db::ok( $wpdb->update( $items, $data, array( 'id' => $item_id ) ) );
						Db::ok( $wpdb->query( $wpdb->prepare( "DELETE FROM $steps WHERE item_id = %d", $item_id ) ) );
					} else {
						Db::ok( $wpdb->insert( $items, $data + array( 'user_id' => $user_id, 'node_id' => $row['project'], 'created_at' => $now ) ) );
						$item_id = (int) $wpdb->insert_id;
					}
					foreach ( array_values( $tasks ) as $i => $task ) {
						Db::ok(
							$wpdb->insert(
								$steps,
								array(
									'item_id'  => $item_id,
									'node_id'  => $task['id'],
									'text'     => '',
									'position' => $i + 1,
								)
							)
						);
					}
				}
				return true;
			}
		);
		if ( is_wp_error( $result ) ) {
			return $result;
		}
		update_user_meta( $user_id, self::META, Calendar::today() );
		update_user_meta( $user_id, self::META_REV, 1 + (int) get_user_meta( $user_id, self::META_REV, true ) );
		delete_user_meta( $user_id, self::META_CLR );
		return self::state( $user_id );
	}

	/**
	 * Дело разбора: новое или прежнее; шаги заменяются, отметки совпадающих по тексту шагов сохраняются.
	 *
	 * @param array<string,mixed> $row      Проверенная строка.
	 * @param int                 $user_id  Пользователь.
	 * @param int                 $position Место.
	 * @param string              $now      Время.
	 * @throws Db_Failure Если запрос не выполнился.
	 */
	private static function save_item( array $row, int $user_id, int $position, string $now ): void {
		global $wpdb;
		$items = Schema::table( 'plan_items' );
		$steps = Schema::table( 'plan_steps' );
		$data  = array(
			'sector'       => $row['sector'],
			'due_on'       => $row['due_on'],
			'estimate_min' => $row['estimate'],
			'position'     => $position,
		);
		$done  = array();
		if ( $row['id'] ) {
			$id = $row['id'];
			Db::ok( $wpdb->update( $items, $data, array( 'id' => $id ) ) );
			if ( ! $row['steps_on'] ) {
				return; // Шаги не присланы — прежние остаются.
			}
			foreach ( (array) $wpdb->get_results( $wpdb->prepare( "SELECT text, is_done FROM $steps WHERE item_id = %d", $id ), ARRAY_A ) as $s ) {
				if ( (int) $s['is_done'] ) {
					$done[ (string) $s['text'] ] = true;
				}
			}
			Db::ok( $wpdb->query( $wpdb->prepare( "DELETE FROM $steps WHERE item_id = %d", $id ) ) );
		} else {
			Db::ok( $wpdb->insert( $items, $data + array( 'user_id' => $user_id, 'title' => $row['title'], 'created_at' => $now ) ) );
			$id = (int) $wpdb->insert_id;
		}
		foreach ( $row['steps'] as $i => $text ) {
			Db::ok(
				$wpdb->insert(
					$steps,
					array(
						'item_id'  => $id,
						'text'     => $text,
						'is_done'  => isset( $done[ $text ] ) ? 1 : 0,
						'position' => $i + 1,
					)
				)
			);
		}
	}

	/**
	 * Проверка одной строки разбора.
	 *
	 * @param array<string,mixed>          $entry    Строка от клиента.
	 * @param array<int,array<string,mixed>> $projects Проекты мастера по id.
	 * @return array<string,mixed>|\WP_Error
	 */
	private static function clean_row( array $entry, array $projects ) {
		$sector = (string) ( $entry['sector'] ?? '' );
		if ( ! in_array( $sector, Plan::SECTORS, true ) ) {
			return Db::bad( 'office_bad_sort', 'Неизвестный сектор строки.' );
		}
		$due = self::due( $entry, 'due_on' );
		if ( is_wp_error( $due ) ) {
			return $due;
		}

		if ( isset( $entry['project_id'] ) ) {
			$pid     = (int) $entry['project_id'];
			$project = $projects[ $pid ] ?? null;
			if ( ! $project ) {
				return Db::conflict( 'office_stale', 'Проект недоступен: он в архиве или убран из календаря. Обнови страницу.' );
			}
			$open  = array_column( $project['tasks'], null, 'id' );
			$tasks = array();
			foreach ( is_array( $entry['tasks'] ?? null ) ? $entry['tasks'] : array() as $t ) {
				$t  = is_array( $t ) ? $t : array();
				$id = (int) ( $t['id'] ?? 0 );
				if ( ! isset( $open[ $id ] ) ) {
					return Db::conflict( 'office_stale', 'Задачи проекта «' . $project['title'] . '» изменились. Обнови страницу.' );
				}
				$est = self::estimate( $t );
				if ( is_wp_error( $est ) ) {
					return $est;
				}
				$tasks[ $id ] = array(
					'id'       => $id,
					'estimate' => $est,
					'set'      => array_key_exists( 'estimate_min', $t ),
				);
			}
			$new = array();
			foreach ( is_array( $entry['new_tasks'] ?? null ) ? $entry['new_tasks'] : array() as $t ) {
				$t     = is_array( $t ) ? $t : array();
				$title = Text::line( $t['title'] ?? '' );
				if ( '' === $title || Text::length( $title ) > Plan::TITLE_MAX ) {
					return Db::bad( 'office_bad_sort', sprintf( 'Название задачи: от 1 до %d символов.', Plan::TITLE_MAX ) );
				}
				$est = self::estimate( $t );
				if ( is_wp_error( $est ) ) {
					return $est;
				}
				$new[] = array(
					'title'    => $title,
					'estimate' => $est,
				);
			}
			if ( count( $tasks ) + count( $new ) > Plan::STEPS_MAX || count( $new ) > self::TASKS_MAX ) {
				return Db::bad( 'office_bad_sort', sprintf( 'В строке проекта не больше %d задач, новых — не больше %d.', Plan::STEPS_MAX, self::TASKS_MAX ) );
			}
			$direction = null;
			if ( $new ) {
				$map = Nodes::project_rows( $pid );
				foreach ( $map as $row ) {
					if ( 1 === $row['depth'] && ! $row['is_archived'] && ( null === $direction || array( $row['position'], $row['id'] ) < array( $direction['position'], $direction['id'] ) ) ) {
						$direction = $row;
					}
				}
				if ( ! $direction ) {
					return Db::bad( 'office_no_direction', 'В проекте «' . $project['title'] . '» нет направления для новой задачи.' );
				}
			}
			return array(
				'kind'      => 'project',
				'id'        => 0,
				'project'   => $pid,
				'sector'    => $sector,
				'tasks'     => array_values( $tasks ),
				'new_tasks' => $new,
				'due_on'    => $due,
				'due_set'   => array_key_exists( 'due_on', $entry ),
				'direction' => $direction ? $direction['id'] : null,
			);
		}

		$id    = (int) ( $entry['id'] ?? 0 );
		$title = '';
		if ( ! $id ) {
			$title = Text::line( $entry['title'] ?? '' );
			if ( '' === $title || Text::length( $title ) > Plan::TITLE_MAX ) {
				return Db::bad( 'office_bad_sort', sprintf( 'Название дела: от 1 до %d символов.', Plan::TITLE_MAX ) );
			}
		}
		$est = self::estimate( $entry );
		if ( is_wp_error( $est ) ) {
			return $est;
		}
		$steps = array();
		foreach ( is_array( $entry['steps'] ?? null ) ? $entry['steps'] : array() as $step ) {
			$text = Text::line( $step );
			if ( '' === $text ) {
				continue;
			}
			if ( Text::length( $text ) > Plan::STEP_MAX ) {
				return Db::bad( 'office_bad_sort', sprintf( 'Шаг: не длиннее %d символов.', Plan::STEP_MAX ) );
			}
			$steps[] = $text;
		}
		if ( count( $steps ) > Plan::STEPS_MAX ) {
			return Db::bad( 'office_bad_sort', sprintf( 'У дела не больше %d шагов.', Plan::STEPS_MAX ) );
		}
		return array(
			'kind'     => 'item',
			'id'       => $id,
			'title'    => $title,
			'sector'   => $sector,
			'due_on'   => $due,
			'estimate' => $est,
			'steps'    => $steps,
			'steps_on' => array_key_exists( 'steps', $entry ),
		);
	}

	/**
	 * Срок: дата или null.
	 *
	 * @param array<string,mixed> $entry Строка.
	 * @param string              $key   Поле.
	 * @return string|null|\WP_Error
	 */
	private static function due( array $entry, string $key ) {
		$value = $entry[ $key ] ?? null;
		if ( null === $value || '' === $value ) {
			return null;
		}
		$date = Calendar::date( $value );
		return $date ? $date : Db::bad( 'office_bad_date', 'Срок: нужна дата.' );
	}

	/**
	 * Оценка в минутах или null.
	 *
	 * @param array<string,mixed> $entry Строка или задача.
	 * @return int|null|\WP_Error
	 */
	private static function estimate( array $entry ) {
		$value = $entry['estimate_min'] ?? null;
		if ( null === $value ) {
			return null;
		}
		if ( ! is_int( $value ) && ! ( is_string( $value ) && ctype_digit( $value ) ) ) {
			return Db::bad( 'office_bad_estimate', 'Оценка: число минут.' );
		}
		$value = (int) $value;
		if ( $value < Nodes::ESTIMATE_MIN || $value > Nodes::ESTIMATE_MAX ) {
			return Db::bad( 'office_bad_estimate', sprintf( 'Оценка: от %d минут до %d часов.', Nodes::ESTIMATE_MIN, Nodes::ESTIMATE_MAX / 60 ) );
		}
		return $value;
	}
}
