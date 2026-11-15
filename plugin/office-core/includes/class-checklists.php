<?php
/**
 * Чек-листы задач и их пункты (ТЗ, 3.4), выборки для правых колонок.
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

	/**
	 * Чек-лист: строка из базы.
	 *
	 * @param int $id Чек-лист.
	 * @return array<string,mixed>|null
	 */
	public static function row( int $id ): ?array {
		global $wpdb;
		$table = Schema::table( 'checklists' );
		$row   = $wpdb->get_row( $wpdb->prepare( "SELECT id, node_id, title, position FROM $table WHERE id = %d", $id ), ARRAY_A );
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
		$row   = $wpdb->get_row( $wpdb->prepare( "SELECT id, checklist_id, text, is_done, done_at, note_id, task_id, position FROM $table WHERE id = %d", $id ), ARRAY_A );
		return $row ? self::cast_item( $row ) : null;
	}

	/**
	 * Узел, которому можно вести чек-лист: проект, задача или подзадача не в архиве.
	 *
	 * @param int $node_id Узел.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function target( int $node_id ) {
		$node = Nodes::row( $node_id );
		if ( ! $node ) {
			return Rest\Base::not_found( 'Задача не найдена. Обнови страницу.' );
		}
		if ( 1 === $node['depth'] ) {
			return Db::bad( 'office_bad_target', 'Чек-листы есть у проектов, задач и подзадач.' );
		}
		if ( Nodes::is_hidden( $node ) ) {
			return Db::conflict( 'office_archived', 'Это в архиве. Сначала верни.' );
		}
		return $node;
	}

	/**
	 * Чек-листы узла с пунктами.
	 *
	 * @param int $node_id Узел.
	 * @return list<array<string,mixed>>
	 */
	public static function for_node( int $node_id ): array {
		return self::load( 'c.node_id = %d', array( $node_id ) )[ $node_id ] ?? array();
	}

	/**
	 * Чек-листы узла для читающего пользователя. Клиент видит чек-листы целиком, но ссылка пункта на заметку и её название
	 * остаются только у заметок, отмеченных «виден клиенту».
	 *
	 * @param int $node_id Узел.
	 * @param int $user_id Пользователь.
	 * @return list<array<string,mixed>>
	 */
	public static function for_reader( int $node_id, int $user_id ): array {
		$lists = self::for_node( $node_id );
		if ( office_can_manage( $user_id ) ) {
			return $lists;
		}
		// Чек-лист проекта клиент не видит.
		$node = Nodes::row( $node_id );
		if ( ! $node || 0 === $node['depth'] ) {
			return array();
		}

		$linked = array();
		foreach ( $lists as $list ) {
			foreach ( $list['items'] as $item ) {
				if ( null !== $item['note_id'] ) {
					$linked[] = $item['note_id'];
				}
			}
		}
		$shown = array();
		if ( $linked ) {
			global $wpdb;
			$notes = Schema::table( 'notes' );
			// phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.PreparedSQL.NotPrepared -- список id приведён к int.
			$shown = array_map( 'intval', (array) $wpdb->get_col( "SELECT id FROM $notes WHERE scope = 'task' AND client_visible = 1 AND id IN (" . Db::ids( $linked ) . ')' ) );
		}
		foreach ( $lists as &$list ) {
			foreach ( $list['items'] as &$item ) {
				if ( null !== $item['note_id'] && ! in_array( $item['note_id'], $shown, true ) ) {
					$item['note_id']    = null;
					$item['note_title'] = null;
				}
			}
			unset( $item );
		}
		unset( $list );
		return $lists;
	}

	/**
	 * Все чек-листы проекта с пунктами по узлам. Для экспорта.
	 *
	 * @param int $project_id Проект.
	 * @return array<int,list<array<string,mixed>>>
	 */
	public static function for_project( int $project_id ): array {
		return self::load( 'n.project_id = %d', array( $project_id ) );
	}

	/**
	 * Новый чек-лист в конце.
	 *
	 * @param int    $node_id Узел.
	 * @param string $title   Название.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function create( int $node_id, string $title ) {
		$node = self::target( $node_id );
		if ( is_wp_error( $node ) ) {
			return $node;
		}
		global $wpdb;
		$table = Schema::table( 'checklists' );
		$now   = Schema::now();
		$pos   = (int) $wpdb->get_var( $wpdb->prepare( "SELECT COALESCE(MAX(position), 0) FROM $table WHERE node_id = %d", $node_id ) ) + 1;
		if ( ! $wpdb->insert(
			$table,
			array(
				'node_id'    => $node_id,
				'title'      => $title,
				'position'   => $pos,
				'created_at' => $now,
				'updated_at' => $now,
			)
		) ) {
			return Rest\Base::db_error();
		}
		Nodes::touch( $node['project_id'] );
		return self::for_list( (int) $wpdb->insert_id ) ?? Rest\Base::db_error();
	}

	/**
	 * Переименование.
	 *
	 * @param int    $id    Чек-лист.
	 * @param string $title Название.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function rename( int $id, string $title ) {
		$list = self::row( $id );
		if ( ! $list ) {
			return Rest\Base::not_found( 'Чек-лист не найден. Обнови страницу.' );
		}
		$node = self::target( $list['node_id'] );
		if ( is_wp_error( $node ) ) {
			return $node;
		}
		global $wpdb;
		$ok = $wpdb->update( Schema::table( 'checklists' ), array( 'title' => $title, 'updated_at' => Schema::now() ), array( 'id' => $id ) ); // phpcs:ignore WordPress.Arrays.ArrayDeclarationSpacing
		if ( false === $ok ) {
			return Rest\Base::db_error();
		}
		return self::for_list( $id ) ?? Rest\Base::db_error();
	}

	/**
	 * Удаление чек-листа вместе с пунктами.
	 *
	 * @param int $id Чек-лист.
	 * @return array{deleted:bool,id:int}|\WP_Error
	 */
	public static function delete( int $id ) {
		$list = self::row( $id );
		if ( ! $list ) {
			return Rest\Base::not_found( 'Чек-лист не найден. Обнови страницу.' );
		}
		$node = self::target( $list['node_id'] );
		if ( is_wp_error( $node ) ) {
			return $node;
		}
		global $wpdb;
		$t = array(
			'lists' => Schema::table( 'checklists' ),
			'items' => Schema::table( 'checklist_items' ),
		);
		return Db::transaction(
			static function () use ( $wpdb, $t, $id, $node ) {
				self::lock_node( $node['id'] );
				Db::ok( $wpdb->query( $wpdb->prepare( "DELETE FROM {$t['items']} WHERE checklist_id = %d", $id ) ) );
				Db::ok( $wpdb->query( $wpdb->prepare( "DELETE FROM {$t['lists']} WHERE id = %d", $id ) ) );
				Nodes::touch( $node['project_id'] );
				return array(
					'deleted' => true,
					'id'      => $id,
				);
			}
		);
	}

	/**
	 * Задача, на которую можно сослаться из чек-листа проекта: задача или подзадача того же проекта не в архиве.
	 *
	 * @param int                 $task_id Узел.
	 * @param array<string,mixed> $node    Проект, которому принадлежит чек-лист.
	 * @return array<string,mixed>|\WP_Error
	 */
	private static function link_target( int $task_id, array $node ) {
		if ( 0 !== $node['depth'] ) {
			return Db::bad( 'office_bad_task', 'Привязка к задаче есть только у чек-листа проекта.' );
		}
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
	 * Новый пункт в конце. У чек-листа проекта вместо текста можно дать задачу: текстом станет её название.
	 *
	 * @param int      $list_id Чек-лист.
	 * @param string   $text    Текст; пустой допустим только вместе с задачей.
	 * @param int|null $task_id Задача или подзадача проекта (только чек-лист проекта).
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function add_item( int $list_id, string $text, ?int $task_id = null ) {
		$list = self::row( $list_id );
		if ( ! $list ) {
			return Rest\Base::not_found( 'Чек-лист не найден. Обнови страницу.' );
		}
		$node = self::target( $list['node_id'] );
		if ( is_wp_error( $node ) ) {
			return $node;
		}
		$text = self::item_text( $node, $text, $task_id );
		if ( is_wp_error( $text ) ) {
			return $text;
		}
		$id = Db::transaction( static fn() => self::insert_item( $list_id, $text, $task_id ) );
		if ( is_wp_error( $id ) ) {
			return $id;
		}
		Nodes::touch( $node['project_id'] );
		return self::item( $id ) ?? Rest\Base::db_error();
	}

	/**
	 * Новый пункт чек-листа проекта без номера чек-листа: в первый чек-лист проекта, а если чек-листа нет — в новый
	 * «Чек-лист проекта». Строка проекта заблокирована до конца транзакции: из двух одновременных запросов второй ждёт
	 * первый и добавляет пункт в уже созданный чек-лист, второго чек-листа не появляется.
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
		if ( 0 !== $node['depth'] ) {
			return Db::bad( 'office_bad_target', 'Без чек-листа пункт добавляется только в чек-лист проекта.' );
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
				$list_id = (int) $wpdb->get_var( $wpdb->prepare( "SELECT id FROM $lists WHERE node_id = %d ORDER BY position, id LIMIT 1 FOR UPDATE", $node_id ) );
				if ( ! $list_id ) {
					$now = Schema::now();
					Db::ok(
						$wpdb->insert(
							$lists,
							array(
								'node_id'    => $node_id,
								'title'      => self::PROJECT_TITLE,
								'position'   => 1,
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
	 * @param array<string,mixed> $node    Узел чек-листа.
	 * @param string              $text    Текст.
	 * @param int|null            $task_id Задача.
	 * @return string|\WP_Error
	 */
	private static function item_text( array $node, string $text, ?int $task_id ) {
		if ( $task_id ) {
			$task = self::link_target( $task_id, $node );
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
	 * Вставка пункта в конец чек-листа. Вызывается внутри транзакции.
	 *
	 * @param int      $list_id Чек-лист.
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
	 * Блокирует строку узла до конца транзакции. Порядок блокировок везде один: узел, чек-лист, пункты.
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
	 * Правка пункта: текст, отметка, ссылка на заметку (0 — снять; заметка той же задачи, у чек-листа проекта ссылок на заметки нет),
	 * ссылка на задачу проекта (0 — снять; только у чек-листа проекта).
	 *
	 * @param int                 $id     Пункт.
	 * @param array<string,mixed> $fields text, done, note_id, task_id.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function update_item( int $id, array $fields ) {
		$item = self::item_row( $id );
		$list = $item ? self::row( $item['checklist_id'] ) : null;
		if ( ! $item || ! $list ) {
			return Rest\Base::not_found( 'Пункт не найден. Обнови страницу.' );
		}
		$node = self::target( $list['node_id'] );
		if ( is_wp_error( $node ) ) {
			return $node;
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
		if ( array_key_exists( 'note_id', $fields ) ) {
			$note_id = (int) $fields['note_id'];
			if ( $note_id > 0 && 0 === $node['depth'] ) {
				return Db::bad( 'office_bad_note', 'У чек-листа проекта нет ссылок на посты.' );
			}
			if ( $note_id > 0 ) {
				$note = Notes::row( $note_id );
				if ( ! $note || $note['node_id'] !== $node['id'] ) {
					return Db::bad( 'office_bad_note', 'Связать можно только с постом этой же задачи.' );
				}
			}
			$data['note_id'] = $note_id > 0 ? $note_id : null;
		}
		if ( array_key_exists( 'task_id', $fields ) ) {
			$task_id = (int) $fields['task_id'];
			if ( $task_id > 0 ) {
				$task = self::link_target( $task_id, $node );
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
		Nodes::touch( $node['project_id'] );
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
		$node = self::target( $list['node_id'] );
		if ( is_wp_error( $node ) ) {
			return $node;
		}
		global $wpdb;
		if ( false === $wpdb->delete( Schema::table( 'checklist_items' ), array( 'id' => $id ), array( '%d' ) ) ) {
			return Rest\Base::db_error();
		}
		Nodes::touch( $node['project_id'] );
		return array(
			'deleted' => true,
			'id'      => $id,
		);
	}

	/**
	 * Порядок пунктов: полный список id чек-листа в новом порядке.
	 *
	 * @param int   $list_id Чек-лист.
	 * @param int[] $ids     Id пунктов.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function reorder_items( int $list_id, array $ids ) {
		$list = self::row( $list_id );
		if ( ! $list ) {
			return Rest\Base::not_found( 'Чек-лист не найден. Обнови страницу.' );
		}
		$node = self::target( $list['node_id'] );
		if ( is_wp_error( $node ) ) {
			return $node;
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
	 * Незавершённые чек-листы задач проекта в порядке дерева. Задача попадает в список, пока в ней есть невыполненный пункт.
	 *
	 * @param int $project_id Проект.
	 * @return list<array<string,mixed>>
	 */
	public static function open_in_project( int $project_id ): array {
		return self::project_tasks( $project_id, false );
	}

	/**
	 * Чек-листы задач «В работе» по всем доступным проектам, сгруппированные по проектам.
	 *
	 * @param int $user_id Пользователь.
	 * @return list<array<string,mixed>>
	 */
	public static function active( int $user_id ): array {
		$out = array();
		foreach ( Projects::visible( $user_id ) as $project ) {
			$tasks = self::project_tasks( $project['id'], true );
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
	 * Задачи проекта с чек-листами в порядке дерева.
	 *
	 * @param int  $project_id  Проект.
	 * @param bool $in_progress true — задачи «В работе» с любым чек-листом; false — задачи с невыполненными пунктами.
	 * @return list<array<string,mixed>>
	 */
	private static function project_tasks( int $project_id, bool $in_progress ): array {
		$map = Nodes::project_rows( $project_id );
		if ( ! isset( $map[ $project_id ] ) || $map[ $project_id ]['is_archived'] ) {
			return array();
		}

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

		$order = array();
		$walk  = static function ( int $id, array $path ) use ( &$walk, &$order, $children, $map ): void {
			foreach ( $children[ $id ] ?? array() as $row ) {
				if ( $row['depth'] >= 2 ) {
					$order[] = array( $row, $path );
				}
				$walk( $row['id'], $row['depth'] >= 1 ? array_merge( $path, array( $row['title'] ) ) : $path );
			}
		};
		$walk( $project_id, array() );

		$lists = self::load( 'n.project_id = %d', array( $project_id ) );
		$out   = array();
		foreach ( $order as [ $row, $path ] ) {
			$node_lists = $lists[ $row['id'] ] ?? array();
			if ( ! $node_lists ) {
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
			if ( $in_progress ? 'in_progress' !== $row['status'] : $done >= $total ) {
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
	 * Чек-лист по id в виде ответа API.
	 *
	 * @param int $id Чек-лист.
	 * @return array<string,mixed>|null
	 */
	private static function for_list( int $id ): ?array {
		$list = self::row( $id );
		if ( ! $list ) {
			return null;
		}
		foreach ( self::load( 'c.id = %d', array( $id ) )[ $list['node_id'] ] ?? array() as $l ) {
			if ( $l['id'] === $id ) {
				return $l;
			}
		}
		return null;
	}

	/**
	 * Пункт для ответа API, с названием связанной заметки.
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
	 * Чек-листы с пунктами по условию, сгруппированные по узлам.
	 *
	 * @param string           $where Условие над таблицами c (чек-листы) и n (узлы), с плейсхолдерами.
	 * @param array<int,mixed> $args  Значения.
	 * @return array<int,list<array<string,mixed>>>
	 */
	private static function load( string $where, array $args ): array {
		global $wpdb;
		$lists = Schema::table( 'checklists' );
		$items = Schema::table( 'checklist_items' );
		$nodes = Schema::table( 'nodes' );
		$notes = Schema::table( 'notes' );

		// Плейсхолдеры стоят в $where, который собирают вызывающие методы этого класса.
		// phpcs:disable WordPress.DB.PreparedSQLPlaceholders.UnfinishedPrepare
		$rows = $wpdb->get_results(
			$wpdb->prepare(
				"SELECT c.id AS list_id, c.node_id, c.title AS list_title, c.position AS list_pos,
					i.id AS item_id, i.text, i.is_done, i.done_at, i.note_id, i.position AS item_pos,
					nt.title AS note_title, LEFT(nt.content_text, 120) AS note_text,
					tk.id AS task_id, tk.title AS task_title
				FROM $lists c
				JOIN $nodes n ON n.id = c.node_id
				LEFT JOIN $items i ON i.checklist_id = c.id
				LEFT JOIN $notes nt ON nt.id = i.note_id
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
			$node_id = (int) $row['node_id'];
			$list_id = (int) $row['list_id'];
			if ( ! isset( $out[ $node_id ][ $list_id ] ) ) {
				$out[ $node_id ][ $list_id ] = array(
					'id'       => $list_id,
					'node_id'  => $node_id,
					'title'    => (string) $row['list_title'],
					'position' => (int) $row['list_pos'],
					'items'    => array(),
				);
			}
			if ( null !== $row['item_id'] ) {
				$note_label = null;
				if ( null !== $row['note_id'] ) {
					$note_label = '' !== (string) $row['note_title'] ? (string) $row['note_title'] : Sanitizer::excerpt( (string) $row['note_text'], 60 );
				}
				$out[ $node_id ][ $list_id ]['items'][] = array(
					'id'         => (int) $row['item_id'],
					'checklist'  => $list_id,
					'text'       => (string) $row['text'],
					'done'       => (bool) (int) $row['is_done'],
					'done_at'    => Db::iso( $row['done_at'] ),
					'note_id'    => null === $row['note_id'] ? null : (int) $row['note_id'],
					'note_title' => $note_label,
					'task_id'    => null === $row['task_id'] ? null : (int) $row['task_id'],
					'task_title' => null === $row['task_id'] ? null : (string) $row['task_title'],
					'task_url'   => null === $row['task_id'] ? null : home_url( '/task/' . (int) $row['task_id'] . '/' ),
					'position'   => (int) $row['item_pos'],
				);
			}
		}
		return array_map( 'array_values', $out );
	}

	/**
	 * Типы полей чек-листа.
	 *
	 * @param array<string,mixed> $row Строка из базы.
	 * @return array<string,mixed>
	 */
	private static function cast_list( array $row ): array {
		return array(
			'id'       => (int) $row['id'],
			'node_id'  => (int) $row['node_id'],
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
			'note_id'      => null === $row['note_id'] ? null : (int) $row['note_id'],
			'task_id'      => null === $row['task_id'] ? null : (int) $row['task_id'],
			'position'     => (int) $row['position'],
		);
	}
}
