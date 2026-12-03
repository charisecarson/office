<?php
/**
 * Единый чек-лист проекта: разделы и их пункты (ТЗ, 3.4 и 11.6), выборки для правых колонок.
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

// phpcs:disable WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- свои таблицы, имена из Schema::table(), списки id приведены к int.

/**
 * Чек-лист принадлежит проекту (глубина 0), задаче или подзадаче (глубина 2 и больше); у направления его нет. Вложенных пунктов нет.
 * Чек-лист проекта виден только команде; его пункт — свободный текст или ссылка на задачу или подзадачу того же проекта (`task_id`).
 */
final class Checklists {

	public const TITLE_MAX     = 255;
	public const TEXT_MAX      = 1000;
	public const DEFAULT       = 'Чек-лист';
	public const PROJECT_TITLE = 'Чек-лист проекта';
	public const MAX_SECTIONS  = 200;

	/**
	 * Раздел: строка из базы.
	 *
	 * @param int $id Раздел.
	 * @return array<string,mixed>|null
	 */
	public static function row( int $id ): ?array {
		global $wpdb;
		$table = Schema::table( 'checklists' );
		$row   = $wpdb->get_row( $wpdb->prepare( "SELECT id, node_id, task_id, title, position FROM $table WHERE id = %d", $id ), ARRAY_A );
		return $row ? self::cast_list( $row ) : null;
	}

	/**
	 * Пункт: строка из базы.
	 *
	 * @param int $id Пункт.
	 * @return array<string,mixed>|null
	 */
	public static function item_row( int $id ): ?array {
		global $wpdb;
		$table = Schema::table( 'checklist_items' );
		$row   = $wpdb->get_row( $wpdb->prepare( "SELECT id, checklist_id, text, is_done, done_at, task_id, position FROM $table WHERE id = %d", $id ), ARRAY_A );
		return $row ? self::cast_item( $row ) : null;
	}

	/**
	 * Проект, в котором ведётся чек-лист: не в архиве.
	 *
	 * @param int $project_id Проект.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function target( int $project_id ) {
		$node = Nodes::row( $project_id );
		if ( ! $node ) {
			return Rest\Base::not_found( 'Проект не найден. Обнови страницу.' );
		}
		if ( 0 !== $node['depth'] ) {
			return Db::bad( 'office_bad_target', 'Чек-лист один на проект: раздел создаётся в проекте, к задаче его можно привязать.' );
		}
		if ( Nodes::is_hidden( $node ) ) {
			return Db::conflict( 'office_archived', 'Это в архиве. Сначала верни.' );
		}
		return $node;
	}

	/**
	 * Проект раздела; раздел, привязанный к архивной задаче, недоступен, пока задача в архиве.
	 *
	 * @param array<string,mixed> $list Раздел.
	 * @return array<string,mixed>|\WP_Error Проект.
	 */
	private static function section_target( array $list ) {
		$project = self::target( $list['node_id'] );
		if ( is_wp_error( $project ) ) {
			return $project;
		}
		if ( null !== $list['task_id'] ) {
			$task = Nodes::row( $list['task_id'] );
			if ( ! $task || Nodes::is_hidden( $task ) ) {
				return Db::conflict( 'office_archived', 'Задача раздела в архиве. Сначала верни.' );
			}
		}
		return $project;
	}

	/**
	 * Разделы чек-листа для экрана: проект — все по порядку; задача или подзадача — те же, но разделы этой задачи первыми
	 * (ТЗ, 11.6). У направления разделов нет.
	 *
	 * @param int $node_id Проект, задача или подзадача.
	 * @return list<array<string,mixed>>
	 */
	public static function for_node( int $node_id ): array {
		$node = Nodes::row( $node_id );
		if ( ! $node || 1 === $node['depth'] ) {
			return array();
		}
		$sections = self::sections( $node['project_id'] );
		if ( 0 === $node['depth'] ) {
			return $sections;
		}
		$own  = array_values( array_filter( $sections, static fn( $s ) => $s['task_id'] === $node_id ) );
		$rest = array_values( array_filter( $sections, static fn( $s ) => $s['task_id'] !== $node_id ) );
		return array_merge( $own, $rest );
	}

	/**
	 * Видимые разделы проекта с пунктами по порядку. Раздел, привязанный к задаче в архиве, не показывается.
	 *
	 * @param int                                 $project_id Проект.
	 * @param array<int,array<string,mixed>>|null $map        Узлы проекта, если они уже загружены.
	 * @return list<array<string,mixed>>
	 */
	public static function sections( int $project_id, ?array $map = null ): array {
		$map ??= Nodes::project_rows( $project_id );
		if ( ! isset( $map[ $project_id ] ) ) {
			return array();
		}
		$out = array();
		foreach ( self::load( 'c.node_id = %d', array( $project_id ) ) as $list ) {
			$list = self::with_task( $list, $map );
			if ( null !== $list ) {
				$out[] = $list;
			}
		}
		return $out;
	}

	/**
	 * Разделы проекта для экспорта по месту в дереве: у задачи её разделы, у проекта свободные.
	 *
	 * @param int $project_id Проект.
	 * @return array<int,list<array<string,mixed>>>
	 */
	public static function export_map( int $project_id ): array {
		$out = array();
		foreach ( self::sections( $project_id ) as $list ) {
			$out[ $list['task_id'] ?? $list['node_id'] ][] = $list;
		}
		return $out;
	}

	/**
	 * Число пунктов по задачам проекта, у которых есть раздел: [готово, всего].
	 *
	 * @param int $project_id Проект.
	 * @return array<int,array{0:int,1:int}>
	 */
	public static function counts( int $project_id ): array {
		global $wpdb;
		$lists = Schema::table( 'checklists' );
		$items = Schema::table( 'checklist_items' );
		$rows  = $wpdb->get_results(
			$wpdb->prepare(
				"SELECT c.task_id, COUNT(i.id) AS total, COALESCE(SUM(i.is_done), 0) AS done
				FROM $lists c
				JOIN $items i ON i.checklist_id = c.id
				WHERE c.node_id = %d AND c.task_id IS NOT NULL
				GROUP BY c.task_id",
				$project_id
			),
			ARRAY_A
		);
		$out   = array();
		foreach ( $rows ? $rows : array() as $row ) {
			$out[ (int) $row['task_id'] ] = array( (int) $row['done'], (int) $row['total'] );
		}
		return $out;
	}

	/**
	 * Новый раздел в конце: свободный (с названием) или привязанный к задаче или подзадаче проекта (название берётся у задачи).
	 *
	 * @param int      $project_id Проект.
	 * @param string   $title      Название свободного раздела.
	 * @param int|null $task_id    Задача.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function create( int $project_id, string $title, ?int $task_id = null ) {
		$project = self::target( $project_id );
		if ( is_wp_error( $project ) ) {
			return $project;
		}
		global $wpdb;
		$table = Schema::table( 'checklists' );
		$id    = Db::transaction(
			static function () use ( $wpdb, $table, $project, $project_id, $title, $task_id ) {
				self::lock_node( $project_id );
				if ( (int) $wpdb->get_var( $wpdb->prepare( "SELECT COUNT(*) FROM $table WHERE node_id = %d", $project_id ) ) >= self::MAX_SECTIONS ) {
					return Db::conflict( 'office_limit', sprintf( 'В проекте не больше %d разделов.', self::MAX_SECTIONS ) );
				}
				if ( $task_id ) {
					$task = self::section_task( $task_id, $project, 0 );
					if ( is_wp_error( $task ) ) {
						return $task;
					}
					$title = mb_substr( Text::line( $task['title'] ), 0, self::TITLE_MAX, 'UTF-8' );
				}
				$now = Schema::now();
				$pos = (int) $wpdb->get_var( $wpdb->prepare( "SELECT COALESCE(MAX(position), 0) FROM $table WHERE node_id = %d", $project_id ) ) + 1;
				Db::ok(
					$wpdb->insert(
						$table,
						array(
							'node_id'    => $project_id,
							'task_id'    => $task_id ? $task_id : null,
							'title'      => $title,
							'position'   => $pos,
							'created_at' => $now,
							'updated_at' => $now,
						)
					)
				);
				return (int) $wpdb->insert_id;
			}
		);
		if ( is_wp_error( $id ) ) {
			return $id;
		}
		Nodes::touch( $project['project_id'] );
		return self::for_list( $id ) ?? Rest\Base::db_error();
	}

	/**
	 * Правка раздела: название (только у свободного) и привязка к задаче (`task_id` — привязать, 0 — отвязать: раздел остаётся свободным
	 * с названием задачи).
	 *
	 * @param int                 $id     Раздел.
	 * @param array<string,mixed> $fields title, task_id.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function update( int $id, array $fields ) {
		$list = self::row( $id );
		if ( ! $list ) {
			return Rest\Base::not_found( 'Раздел не найден. Обнови страницу.' );
		}
		$project = self::section_target( $list );
		if ( is_wp_error( $project ) ) {
			return $project;
		}
		global $wpdb;
		$table = Schema::table( 'checklists' );
		$done  = Db::transaction(
			static function () use ( $wpdb, $table, $list, $project, $fields, $id ) {
				self::lock_node( $project['id'] );
				$task_id = $list['task_id'];
				$title   = $list['title'];
				if ( array_key_exists( 'task_id', $fields ) ) {
					$new = (int) $fields['task_id'];
					if ( $new > 0 ) {
						$task = self::section_task( $new, $project, $id );
						if ( is_wp_error( $task ) ) {
							return $task;
						}
						$task_id = $new;
						$title   = mb_substr( Text::line( $task['title'] ), 0, self::TITLE_MAX, 'UTF-8' );
					} elseif ( null !== $task_id ) {
						$task    = Nodes::row( $task_id );
						$task_id = null;
						$title   = $task ? mb_substr( Text::line( $task['title'] ), 0, self::TITLE_MAX, 'UTF-8' ) : self::DEFAULT;
					}
				}
				if ( isset( $fields['title'] ) ) {
					if ( null !== $task_id ) {
						return Db::bad( 'office_attached_title', 'Раздел задачи называется как задача: переименуй задачу.' );
					}
					$title = (string) $fields['title'];
				}
				Db::ok(
					$wpdb->update(
						$table,
						array(
							'task_id'    => $task_id,
							'title'      => $title,
							'updated_at' => Schema::now(),
						),
						array( 'id' => $id )
					)
				);
				return true;
			}
		);
		if ( is_wp_error( $done ) ) {
			return $done;
		}
		Nodes::touch( $project['project_id'] );
		return self::for_list( $id ) ?? Rest\Base::db_error();
	}

	/**
	 * Удаление раздела вместе с пунктами.
	 *
	 * @param int $id Раздел.
	 * @return array{deleted:bool,id:int}|\WP_Error
	 */
	public static function delete( int $id ) {
		$list = self::row( $id );
		if ( ! $list ) {
			return Rest\Base::not_found( 'Раздел не найден. Обнови страницу.' );
		}
		$project = self::section_target( $list );
		if ( is_wp_error( $project ) ) {
			return $project;
		}
		global $wpdb;
		$t = array(
			'lists' => Schema::table( 'checklists' ),
			'items' => Schema::table( 'checklist_items' ),
		);
		return Db::transaction(
			static function () use ( $wpdb, $t, $id, $project ) {
				self::lock_node( $project['id'] );
				Db::ok( $wpdb->query( $wpdb->prepare( "DELETE FROM {$t['items']} WHERE checklist_id = %d", $id ) ) );
				Db::ok( $wpdb->query( $wpdb->prepare( "DELETE FROM {$t['lists']} WHERE id = %d", $id ) ) );
				Nodes::touch( $project['project_id'] );
				return array(
					'deleted' => true,
					'id'      => $id,
				);
			}
		);
	}

	/**
	 * Задача, к которой можно привязать раздел: задача или подзадача этого проекта не в архиве, у которой ещё нет раздела
	 * (кроме $except). Вызывается под блокировкой проекта.
	 *
	 * @param int                 $task_id Узел.
	 * @param array<string,mixed> $project Проект.
	 * @param int                 $except  Раздел, который не считается.
	 * @return array<string,mixed>|\WP_Error
	 */
	private static function section_task( int $task_id, array $project, int $except ) {
		$task = Nodes::row( $task_id );
		if ( ! $task || $task['project_id'] !== $project['id'] || $task['depth'] < 2 || Nodes::is_hidden( $task ) ) {
			return Db::bad( 'office_bad_task', 'Привязать можно задачу или подзадачу этого проекта, не из архива.' );
		}
		global $wpdb;
		$table = Schema::table( 'checklists' );
		if ( (int) $wpdb->get_var( $wpdb->prepare( "SELECT COUNT(*) FROM $table WHERE task_id = %d AND id <> %d", $task_id, $except ) ) > 0 ) {
			return Db::conflict( 'office_section_exists', 'У этой задачи уже есть раздел.' );
		}
		return $task;
	}

	/**
	 * Задача, на которую можно сослаться из пункта: задача или подзадача того же проекта не в архиве.
	 *
	 * @param int                 $task_id Узел.
	 * @param array<string,mixed> $node    Проект.
	 * @return array<string,mixed>|\WP_Error
	 */
	private static function link_target( int $task_id, array $node ) {
		$task = Nodes::row( $task_id );
		if ( ! $task || $task['project_id'] !== $node['id'] || $task['depth'] < 2 || Nodes::is_hidden( $task ) ) {
			return Db::bad( 'office_bad_task', 'Привязать можно задачу или подзадачу этого проекта, не из архива.' );
		}
		return $task;
	}

	/**
	 * Обнуляет ссылки пунктов на задачи, когда они уходят в архив, удаляются или покидают проект. Вызывается внутри транзакции.
	 *
	 * @param int[] $ids Узлы поддерева.
	 * @throws Db_Failure Если запрос не выполнился.
	 */
	public static function unlink_tasks( array $ids ): void {
		global $wpdb;
		$items = Schema::table( 'checklist_items' );
		Db::ok( $wpdb->query( "UPDATE $items SET task_id = NULL WHERE task_id IN (" . Db::ids( $ids ) . ')' ) ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.PreparedSQL.NotPrepared -- список id приведён к int.
	}

	/**
	 * Перенос поддерева в другой проект: разделы переехавших задач уходят в чек-лист нового проекта в конец, пункты, отметки и порядок
	 * сохраняются, а ссылки пунктов на задачи другого проекта обнуляются. Вызывается внутри транзакции после смены проекта у узлов.
	 *
	 * @param int[] $subtree Узлы переносимого поддерева.
	 * @param int   $new_pid Новый проект.
	 * @throws Db_Failure Если запрос не выполнился.
	 */
	public static function on_move( array $subtree, int $new_pid ): void {
		global $wpdb;
		$lists = Schema::table( 'checklists' );
		$items = Schema::table( 'checklist_items' );
		$ids   = Db::ids( $subtree );
		// phpcs:disable WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.PreparedSQL.NotPrepared -- список id приведён к int.
		$moving = array_map( 'intval', (array) $wpdb->get_col( "SELECT id FROM $lists WHERE task_id IN ($ids) ORDER BY position, id" ) );
		$pos    = (int) $wpdb->get_var( $wpdb->prepare( "SELECT COALESCE(MAX(position), 0) FROM $lists WHERE node_id = %d", $new_pid ) );
		foreach ( $moving as $list_id ) {
			Db::ok( $wpdb->update( $lists, array( 'node_id' => $new_pid, 'position' => ++$pos ), array( 'id' => $list_id ), array( '%d', '%d' ), array( '%d' ) ) ); // phpcs:ignore WordPress.Arrays.ArrayDeclarationSpacing
		}
		// Пункты разделов старого проекта больше не ссылаются на задачи, ушедшие в другой проект.
		Db::ok( $wpdb->query( $wpdb->prepare( "UPDATE $items i JOIN $lists c ON c.id = i.checklist_id SET i.task_id = NULL WHERE i.task_id IN ($ids) AND c.node_id <> %d", $new_pid ) ) );
		// Пункты переехавших разделов не ссылаются на задачи, оставшиеся в старом проекте.
		Db::ok( $wpdb->query( $wpdb->prepare( "UPDATE $items i JOIN $lists c ON c.id = i.checklist_id SET i.task_id = NULL WHERE c.task_id IN ($ids) AND c.node_id = %d AND i.task_id IS NOT NULL AND i.task_id NOT IN ($ids)", $new_pid ) ) );
		// phpcs:enable WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.PreparedSQL.NotPrepared
	}

	/**
	 * Новый пункт в конце. У пункта можно вместо текста дать задачу: текстом станет её название.
	 *
	 * @param int      $list_id Раздел.
	 * @param string   $text    Текст; пустой допустим только вместе с задачей.
	 * @param int|null $task_id Задача или подзадача проекта.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function add_item( int $list_id, string $text, ?int $task_id = null ) {
		$list = self::row( $list_id );
		if ( ! $list ) {
			return Rest\Base::not_found( 'Раздел не найден. Обнови страницу.' );
		}
		$project = self::section_target( $list );
		if ( is_wp_error( $project ) ) {
			return $project;
		}
		$text = self::item_text( $project, $text, $task_id );
		if ( is_wp_error( $text ) ) {
			return $text;
		}
		$id = Db::transaction( static fn() => self::insert_item( $list_id, $text, $task_id ) );
		if ( is_wp_error( $id ) ) {
			return $id;
		}
		Nodes::touch( $project['project_id'] );
		return self::item( $id ) ?? Rest\Base::db_error();
	}

	/**
	 * Новый пункт без номера раздела: в первый свободный раздел проекта, а если такого нет — в новый «Чек-лист проекта». Строка
	 * проекта заблокирована до конца транзакции: из двух одновременных запросов второй ждёт первый и добавляет пункт в уже созданный
	 * раздел, второго не появляется.
	 *
	 * @param int      $node_id Проект.
	 * @param string   $text    Текст; пустой допустим только вместе с задачей.
	 * @param int|null $task_id Задача или подзадача проекта.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function add_project_item( int $node_id, string $text, ?int $task_id = null ) {
		$node = self::target( $node_id );
		if ( is_wp_error( $node ) ) {
			return $node;
		}
		$text = self::item_text( $node, $text, $task_id );
		if ( is_wp_error( $text ) ) {
			return $text;
		}
		global $wpdb;
		$lists = Schema::table( 'checklists' );
		$id    = Db::transaction(
			static function () use ( $wpdb, $lists, $node_id, $text, $task_id ) {
				self::lock_node( $node_id );
				$list_id = (int) $wpdb->get_var( $wpdb->prepare( "SELECT id FROM $lists WHERE node_id = %d AND task_id IS NULL ORDER BY position, id LIMIT 1 FOR UPDATE", $node_id ) );
				if ( ! $list_id ) {
					$now = Schema::now();
					$pos = (int) $wpdb->get_var( $wpdb->prepare( "SELECT COALESCE(MAX(position), 0) FROM $lists WHERE node_id = %d", $node_id ) ) + 1;
					Db::ok(
						$wpdb->insert(
							$lists,
							array(
								'node_id'    => $node_id,
								'title'      => self::PROJECT_TITLE,
								'position'   => $pos,
								'created_at' => $now,
								'updated_at' => $now,
							)
						)
					);
					$list_id = (int) $wpdb->insert_id;
				}
				return self::insert_item( $list_id, $text, $task_id );
			}
		);
		if ( is_wp_error( $id ) ) {
			return $id;
		}
		Nodes::touch( $node['project_id'] );
		return self::item( $id ) ?? Rest\Base::db_error();
	}

	/**
	 * Текст нового пункта: у пункта-ссылки на задачу без текста — название задачи.
	 *
	 * @param array<string,mixed> $project Проект.
	 * @param string              $text    Текст.
	 * @param int|null            $task_id Задача.
	 * @return string|\WP_Error
	 */
	private static function item_text( array $project, string $text, ?int $task_id ) {
		if ( $task_id ) {
			$task = self::link_target( $task_id, $project );
			if ( is_wp_error( $task ) ) {
				return $task;
			}
			if ( '' === $text ) {
				$text = mb_substr( Text::line( $task['title'] ), 0, self::TEXT_MAX, 'UTF-8' );
			}
		}
		if ( '' === $text ) {
			return Db::bad( 'office_bad_text', 'Напиши текст пункта.' );
		}
		return $text;
	}

	/**
	 * Вставка пункта в конец раздела. Вызывается внутри транзакции.
	 *
	 * @param int      $list_id Раздел.
	 * @param string   $text    Текст.
	 * @param int|null $task_id Задача.
	 * @return int Id пункта.
	 * @throws Db_Failure Если запрос не выполнился.
	 */
	private static function insert_item( int $list_id, string $text, ?int $task_id ): int {
		global $wpdb;
		$table = Schema::table( 'checklist_items' );
		$now   = Schema::now();
		$pos   = (int) $wpdb->get_var( $wpdb->prepare( "SELECT COALESCE(MAX(position), 0) FROM $table WHERE checklist_id = %d FOR UPDATE", $list_id ) ) + 1;
		Db::ok(
			$wpdb->insert(
				$table,
				array(
					'checklist_id' => $list_id,
					'text'         => $text,
					'is_done'      => 0,
					'task_id'      => $task_id ? $task_id : null,
					'position'     => $pos,
					'created_at'   => $now,
					'updated_at'   => $now,
				)
			)
		);
		return (int) $wpdb->insert_id;
	}

	/**
	 * Блокирует строку узла до конца транзакции. Порядок блокировок везде один: узел, раздел, пункты.
	 *
	 * @param int $node_id Узел.
	 * @throws Db_Failure Если строки нет или запрос не выполнился.
	 */
	private static function lock_node( int $node_id ): void {
		global $wpdb;
		$nodes = Schema::table( 'nodes' );
		if ( null === $wpdb->get_var( $wpdb->prepare( "SELECT id FROM $nodes WHERE id = %d FOR UPDATE", $node_id ) ) ) {
			throw new Db_Failure();
		}
	}

	/**
	 * Правка пункта: текст, отметка, ссылка на задачу проекта (0 — снять).
	 *
	 * @param int                 $id     Пункт.
	 * @param array<string,mixed> $fields text, done, task_id.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function update_item( int $id, array $fields ) {
		$item = self::item_row( $id );
		$list = $item ? self::row( $item['checklist_id'] ) : null;
		if ( ! $item || ! $list ) {
			return Rest\Base::not_found( 'Пункт не найден. Обнови страницу.' );
		}
		$project = self::section_target( $list );
		if ( is_wp_error( $project ) ) {
			return $project;
		}

		$data = array();
		if ( isset( $fields['text'] ) ) {
			$data['text'] = $fields['text'];
		}
		if ( isset( $fields['done'] ) ) {
			$done            = (bool) $fields['done'];
			$data['is_done'] = $done ? 1 : 0;
			if ( $done !== $item['done'] ) {
				$data['done_at'] = $done ? Schema::now() : null;
			}
		}
		if ( array_key_exists( 'task_id', $fields ) ) {
			$task_id = (int) $fields['task_id'];
			if ( $task_id > 0 ) {
				$task = self::link_target( $task_id, $project );
				if ( is_wp_error( $task ) ) {
					return $task;
				}
			}
			$data['task_id'] = $task_id > 0 ? $task_id : null;
		}
		if ( ! $data ) {
			return Db::bad( 'office_nothing', 'Нечего сохранять.' );
		}

		global $wpdb;
		$data['updated_at'] = Schema::now();
		if ( false === $wpdb->update( Schema::table( 'checklist_items' ), $data, array( 'id' => $id ) ) ) {
			return Rest\Base::db_error();
		}
		Nodes::touch( $project['project_id'] );
		return self::item( $id ) ?? Rest\Base::db_error();
	}

	/**
	 * Удаление пункта.
	 *
	 * @param int $id Пункт.
	 * @return array{deleted:bool,id:int}|\WP_Error
	 */
	public static function delete_item( int $id ) {
		$item = self::item_row( $id );
		$list = $item ? self::row( $item['checklist_id'] ) : null;
		if ( ! $item || ! $list ) {
			return Rest\Base::not_found( 'Пункт не найден. Обнови страницу.' );
		}
		$project = self::section_target( $list );
		if ( is_wp_error( $project ) ) {
			return $project;
		}
		global $wpdb;
		if ( false === $wpdb->delete( Schema::table( 'checklist_items' ), array( 'id' => $id ), array( '%d' ) ) ) {
			return Rest\Base::db_error();
		}
		Nodes::touch( $project['project_id'] );
		return array(
			'deleted' => true,
			'id'      => $id,
		);
	}

	/**
	 * Порядок пунктов: полный список id раздела в новом порядке.
	 *
	 * @param int   $list_id Раздел.
	 * @param int[] $ids     Id пунктов.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function reorder_items( int $list_id, array $ids ) {
		$list = self::row( $list_id );
		if ( ! $list ) {
			return Rest\Base::not_found( 'Раздел не найден. Обнови страницу.' );
		}
		$project = self::section_target( $list );
		if ( is_wp_error( $project ) ) {
			return $project;
		}
		global $wpdb;
		$table = Schema::table( 'checklist_items' );
		$have  = array_map( 'intval', $wpdb->get_col( $wpdb->prepare( "SELECT id FROM $table WHERE checklist_id = %d", $list_id ) ) );
		$ids   = array_map( 'intval', $ids );
		$a     = $have;
		$b     = $ids;
		sort( $a );
		sort( $b );
		if ( $a !== $b ) {
			return Db::conflict( 'office_stale', 'Список пунктов изменился. Обнови страницу.' );
		}
		return Db::transaction(
			static function () use ( $wpdb, $table, $ids, $list_id ) {
				foreach ( $ids as $i => $item_id ) {
					Db::ok( $wpdb->update( $table, array( 'position' => $i + 1 ), array( 'id' => $item_id ), array( '%d' ), array( '%d' ) ) );
				}
				return self::for_list( $list_id );
			}
		);
	}

	/**
	 * Разделы задач «В работе» и «Дедлайн» по всем доступным проектам, сгруппированные по проектам и задачам.
	 *
	 * @param int $user_id Пользователь.
	 * @return list<array<string,mixed>>
	 */
	public static function active( int $user_id ): array {
		$out = array();
		foreach ( Projects::visible( $user_id ) as $project ) {
			$tasks = self::active_tasks( $project['id'] );
			if ( $tasks ) {
				$out[] = array(
					'project' => array(
						'id'    => $project['id'],
						'title' => $project['title'],
						'url'   => $project['url'],
					),
					'tasks'   => $tasks,
				);
			}
		}
		return $out;
	}

	/**
	 * Задачи проекта «В работе» и «Дедлайн» с непустыми разделами в порядке дерева.
	 *
	 * @param int $project_id Проект.
	 * @return list<array<string,mixed>>
	 */
	private static function active_tasks( int $project_id ): array {
		$map = Nodes::project_rows( $project_id );
		if ( ! isset( $map[ $project_id ] ) || $map[ $project_id ]['is_archived'] ) {
			return array();
		}
		$by_task = array();
		foreach ( self::sections( $project_id, $map ) as $list ) {
			if ( null !== $list['task_id'] ) {
				$by_task[ $list['task_id'] ][] = $list;
			}
		}
		if ( ! $by_task ) {
			return array();
		}

		$out = array();
		foreach ( self::tree_order( $map, $project_id ) as [ $row, $path ] ) {
			$node_lists = $by_task[ $row['id'] ] ?? array();
			if ( ! $node_lists || ! in_array( $row['status'], Projects::ACTIVE, true ) ) {
				continue;
			}
			$total = 0;
			$done  = 0;
			foreach ( $node_lists as $l ) {
				$total += count( $l['items'] );
				$done  += count( array_filter( $l['items'], static fn( $i ) => $i['done'] ) );
			}
			if ( 0 === $total ) {
				continue;
			}
			$out[] = array(
				'id'     => $row['id'],
				'title'  => $row['title'],
				'url'    => Nodes::url( $row ),
				'status' => in_array( $row['status'], Projects::STATUSES, true ) ? $row['status'] : 'none',
				'path'   => $path,
				'done'   => $done,
				'total'  => $total,
				'lists'  => $node_lists,
			);
		}
		return $out;
	}

	/**
	 * Задачи и подзадачи проекта в порядке дерева, не из архива, с путём из названий направлений и родителей.
	 *
	 * @param array<int,array<string,mixed>> $map        Узлы проекта.
	 * @param int                            $project_id Проект.
	 * @return list<array{0:array<string,mixed>,1:list<string>}>
	 */
	private static function tree_order( array $map, int $project_id ): array {
		$children = array();
		foreach ( $map as $row ) {
			if ( null !== $row['parent_id'] && ! $row['is_archived'] ) {
				$children[ $row['parent_id'] ][] = $row;
			}
		}
		foreach ( $children as &$list ) {
			usort( $list, static fn( $a, $b ) => array( $a['position'], $a['id'] ) <=> array( $b['position'], $b['id'] ) );
		}
		unset( $list );

		// Неявное «Общее» в путь не попадает (№ 719).
		$skip  = Nodes::implicit_id( Nodes::active_children( $project_id, $map ) );
		$order = array();
		$walk  = static function ( int $id, array $path ) use ( &$walk, &$order, $children, $skip ): void {
			foreach ( $children[ $id ] ?? array() as $row ) {
				if ( $row['depth'] >= 2 ) {
					$order[] = array( $row, $path );
				}
				$walk( $row['id'], $row['depth'] >= 1 && $row['id'] !== $skip ? array_merge( $path, array( $row['title'] ) ) : $path );
			}
		};
		$walk( $project_id, array() );
		return $order;
	}

	/**
	 * Переход на схему 19 (ТЗ, 11.6; DECISIONS № 428 и 494): чек-лист задачи становится разделом чек-листа её проекта,
	 * привязанным к задаче; пункты, отметки и их порядок сохраняются, ссылки пунктов на посты обнуляются. Новые разделы встают
	 * после прежних разделов проекта в порядке дерева задач. Повторный вызов ничего не меняет.
	 */
	public static function migrate_to_sections(): void {
		global $wpdb;
		$lists = Schema::table( 'checklists' );
		$items = Schema::table( 'checklist_items' );
		$nodes = Schema::table( 'nodes' );
		// phpcs:disable WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		$wpdb->query( "UPDATE $items SET note_id = NULL WHERE note_id IS NOT NULL" );
		$rows = $wpdb->get_results(
			"SELECT c.id, c.node_id, n.project_id, c.position FROM $lists c JOIN $nodes n ON n.id = c.node_id WHERE n.depth >= 2 ORDER BY n.project_id, c.position, c.id",
			ARRAY_A
		);
		$by_project = array();
		foreach ( $rows ? $rows : array() as $row ) {
			$by_project[ (int) $row['project_id'] ][] = $row;
		}
		foreach ( $by_project as $project_id => $moving ) {
			$order = array();
			foreach ( self::tree_order( Nodes::project_rows( $project_id ), $project_id ) as $i => [ $task ] ) {
				$order[ $task['id'] ] = $i;
			}
			usort(
				$moving,
				static fn( $a, $b ) => array( $order[ (int) $a['node_id'] ] ?? PHP_INT_MAX, (int) $a['position'], (int) $a['id'] )
					<=> array( $order[ (int) $b['node_id'] ] ?? PHP_INT_MAX, (int) $b['position'], (int) $b['id'] )
			);
			$pos = (int) $wpdb->get_var( $wpdb->prepare( "SELECT COALESCE(MAX(position), 0) FROM $lists WHERE node_id = %d", $project_id ) );
			foreach ( $moving as $row ) {
				$wpdb->update(
					$lists,
					array(
						'task_id'  => (int) $row['node_id'],
						'node_id'  => $project_id,
						'position' => ++$pos,
					),
					array( 'id' => (int) $row['id'] ),
					array( '%d', '%d', '%d' ),
					array( '%d' )
				);
			}
		}
		// phpcs:enable WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared
	}

	/**
	 * Раздел по id в виде ответа API.
	 *
	 * @param int $id Раздел.
	 * @return array<string,mixed>|null
	 */
	private static function for_list( int $id ): ?array {
		$list = self::load( 'c.id = %d', array( $id ) )[0] ?? null;
		if ( ! $list ) {
			return null;
		}
		$map = Nodes::project_rows( $list['node_id'] );
		return self::with_task( $list, $map, true );
	}

	/**
	 * Пункт для ответа API.
	 *
	 * @param int $id Пункт.
	 * @return array<string,mixed>|null
	 */
	private static function item( int $id ): ?array {
		$item = self::item_row( $id );
		$list = $item ? self::row( $item['checklist_id'] ) : null;
		if ( ! $list ) {
			return null;
		}
		foreach ( self::for_list( $list['id'] )['items'] ?? array() as $i ) {
			if ( $i['id'] === $id ) {
				return $i;
			}
		}
		return null;
	}

	/**
	 * Добавляет к разделу живые данные его задачи: название, адрес, статус. Раздел задачи в архиве даёт null (кроме $keep).
	 *
	 * @param array<string,mixed>            $list Раздел.
	 * @param array<int,array<string,mixed>> $map  Узлы проекта.
	 * @param bool                           $keep Оставить раздел, даже если задача в архиве.
	 * @return array<string,mixed>|null
	 */
	private static function with_task( array $list, array $map, bool $keep = false ): ?array {
		$list['task'] = null;
		if ( null === $list['task_id'] ) {
			return $list;
		}
		$row = $map[ $list['task_id'] ] ?? null;
		if ( ! $row || $row['depth'] < 2 || ( ! $keep && Nodes::is_hidden( $row, $map ) ) ) {
			return $keep ? $list : null;
		}
		$list['own_title'] = $list['title'];
		$list['title']     = (string) $row['title'];
		$list['task']      = array(
			'id'     => $row['id'],
			'title'  => (string) $row['title'],
			'url'    => Nodes::url( $row ),
			'status' => in_array( $row['status'], Projects::STATUSES, true ) ? $row['status'] : 'none',
			'kind'   => $row['depth'] > 2 ? 'subtask' : 'task',
		);
		return $list;
	}

	/**
	 * Разделы с пунктами по условию, по порядку.
	 *
	 * @param string           $where Условие над таблицами c (разделы) и n (проект), с плейсхолдерами.
	 * @param array<int,mixed> $args  Значения.
	 * @return list<array<string,mixed>>
	 */
	private static function load( string $where, array $args ): array {
		global $wpdb;
		$lists = Schema::table( 'checklists' );
		$items = Schema::table( 'checklist_items' );
		$nodes = Schema::table( 'nodes' );

		// Плейсхолдеры стоят в $where, который собирают вызывающие методы этого класса.
		// phpcs:disable WordPress.DB.PreparedSQLPlaceholders.UnfinishedPrepare
		$rows = $wpdb->get_results(
			$wpdb->prepare(
				"SELECT c.id AS list_id, c.node_id, c.task_id AS list_task, c.title AS list_title, c.position AS list_pos,
					i.id AS item_id, i.text, i.is_done, i.done_at, i.position AS item_pos,
					tk.id AS task_id, tk.title AS task_title
				FROM $lists c
				JOIN $nodes n ON n.id = c.node_id
				LEFT JOIN $items i ON i.checklist_id = c.id
				LEFT JOIN $nodes tk ON tk.id = i.task_id AND tk.depth >= 2 AND tk.is_archived = 0
				WHERE $where
				ORDER BY c.position, c.id, i.position, i.id",
				$args
			),
			ARRAY_A
		);
		// phpcs:enable WordPress.DB.PreparedSQLPlaceholders.UnfinishedPrepare

		$out = array();
		foreach ( $rows ? $rows : array() as $row ) {
			$list_id = (int) $row['list_id'];
			if ( ! isset( $out[ $list_id ] ) ) {
				$out[ $list_id ] = array(
					'id'       => $list_id,
					'node_id'  => (int) $row['node_id'],
					'task_id'  => null === $row['list_task'] ? null : (int) $row['list_task'],
					'title'    => (string) $row['list_title'],
					'position' => (int) $row['list_pos'],
					'items'    => array(),
				);
			}
			if ( null !== $row['item_id'] ) {
				$out[ $list_id ]['items'][] = array(
					'id'         => (int) $row['item_id'],
					'checklist'  => $list_id,
					'text'       => (string) $row['text'],
					'done'       => (bool) (int) $row['is_done'],
					'done_at'    => Db::iso( $row['done_at'] ),
					'task_id'    => null === $row['task_id'] ? null : (int) $row['task_id'],
					'task_title' => null === $row['task_id'] ? null : (string) $row['task_title'],
					'task_url'   => null === $row['task_id'] ? null : home_url( '/task/' . (int) $row['task_id'] . '/' ),
					'position'   => (int) $row['item_pos'],
				);
			}
		}
		return array_values( $out );
	}

	/**
	 * Типы полей раздела.
	 *
	 * @param array<string,mixed> $row Строка из базы.
	 * @return array<string,mixed>
	 */
	private static function cast_list( array $row ): array {
		return array(
			'id'       => (int) $row['id'],
			'node_id'  => (int) $row['node_id'],
			'task_id'  => null === $row['task_id'] ? null : (int) $row['task_id'],
			'title'    => (string) $row['title'],
			'position' => (int) $row['position'],
		);
	}

	/**
	 * Типы полей пункта.
	 *
	 * @param array<string,mixed> $row Строка из базы.
	 * @return array<string,mixed>
	 */
	private static function cast_item( array $row ): array {
		return array(
			'id'           => (int) $row['id'],
			'checklist_id' => (int) $row['checklist_id'],
			'text'         => (string) $row['text'],
			'done'         => (bool) (int) $row['is_done'],
			'task_id'      => null === $row['task_id'] ? null : (int) $row['task_id'],
			'position'     => (int) $row['position'],
		);
	}
}
