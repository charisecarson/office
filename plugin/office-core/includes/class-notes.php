<?php
/**
 * Заметки узлов (ТЗ, 3.3): создание, правка с защитой от затирания, закреп, версии, удаление.
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

// phpcs:disable WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- свои таблицы, имена из Schema::table(), списки id приведены к int.

/**
 * Заметка задачи или проекта: scope = task, node_id — задача, подзадача или корень проекта.
 */
final class Notes {

	public const TITLE_MAX    = 255;
	public const KEEP_REVISIONS = 10;

	private const COLS = 'id, scope, project_id, node_id, title, card_type, content_html, content_md, content_text, is_pinned, position, created_by, created_at, updated_at';

	/**
	 * Строка заметки из базы.
	 *
	 * @param int  $id     Заметка.
	 * @param bool $locked Заблокировать строку до конца транзакции.
	 * @return array<string,mixed>|null
	 */
	public static function row( int $id, bool $locked = false ): ?array {
		global $wpdb;
		$table = Schema::table( 'notes' );
		$cols  = self::COLS;
		$row   = $wpdb->get_row( $wpdb->prepare( "SELECT $cols FROM $table WHERE id = %d" . ( $locked ? ' FOR UPDATE' : '' ), $id ), ARRAY_A );
		return $row ? self::cast( $row ) : null;
	}

	/**
	 * Заметка в виде ответа API.
	 *
	 * @param int $id Заметка.
	 * @return array<string,mixed>|null
	 */
	public static function get( int $id ): ?array {
		$row = self::row( $id );
		return $row ? self::shape( $row ) : null;
	}

	/**
	 * Заметки узла в порядке создания.
	 *
	 * @param int $node_id Узел.
	 * @return list<array<string,mixed>>
	 */
	public static function for_node( int $node_id ): array {
		global $wpdb;
		$table = Schema::table( 'notes' );
		$cols  = self::COLS;
		$rows  = $wpdb->get_results(
			$wpdb->prepare( "SELECT $cols FROM $table WHERE scope = 'task' AND node_id = %d ORDER BY created_at, id", $node_id ),
			ARRAY_A
		);
		return array_map( static fn( $r ) => self::shape( self::cast( $r ) ), $rows ? $rows : array() );
	}

	/**
	 * Узел, к которому можно привязать заметку: проект или задача (не направление), не в архиве.
	 *
	 * @param int $node_id Узел.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function target( int $node_id ) {
		$node = Nodes::row( $node_id );
		if ( ! $node ) {
			return Rest\Base::not_found( 'Место для заметки не найдено. Обнови страницу.' );
		}
		if ( 1 === $node['depth'] ) {
			return Db::bad( 'office_bad_target', 'Заметки есть у проекта и задач, у направления их нет.' );
		}
		if ( Nodes::is_hidden( $node ) ) {
			return Db::conflict( 'office_archived', 'Это в архиве. Сначала верни.' );
		}
		return $node;
	}

	/**
	 * Новая заметка в конце ленты.
	 *
	 * @param int         $node_id Узел.
	 * @param string|null $title   Заголовок или null.
	 * @param string      $html    HTML от клиента.
	 * @param string      $md      Markdown от клиента.
	 * @param int         $user_id Автор.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function create( int $node_id, ?string $title, string $html, string $md, int $user_id ) {
		$node = self::target( $node_id );
		if ( is_wp_error( $node ) ) {
			return $node;
		}
		$html = Sanitizer::clean( $html );
		if ( Sanitizer::is_blank( $html ) ) {
			return Db::bad( 'office_empty', 'Заметка пустая.' );
		}

		global $wpdb;
		$table = Schema::table( 'notes' );
		$now   = Schema::now();
		$data  = array(
			'scope'        => 'task',
			'project_id'   => $node['project_id'],
			'node_id'      => $node['id'],
			'title'        => $title,
			'content_html' => $html,
			'content_md'   => self::clean_md( $md ),
			'content_text' => Sanitizer::to_text( $html ),
			'is_pinned'    => 0,
			'position'     => 0,
			'created_by'   => $user_id,
			'created_at'   => $now,
			'updated_at'   => $now,
		);

		return Db::transaction(
			static function () use ( $wpdb, $table, $data, $node ) {
				Db::ok( $wpdb->insert( $table, $data ) );
				$id = (int) $wpdb->insert_id;
				self::sync_files( $id, $data['content_html'], $node['project_id'], $node['id'] );
				Nodes::touch( $node['project_id'] );
				return self::get( $id );
			}
		);
	}

	/**
	 * Правка. Заголовок и текст — только с версией, с которой клиент открыл заметку (иначе 409, если на сервере новее).
	 * Закреп версию не проверяет и время правки не меняет.
	 *
	 * @param int                 $id       Заметка.
	 * @param array<string,mixed> $fields   title (string|null), content_html, content_md, is_pinned.
	 * @param string|null         $expected updated_at клиента (DATETIME в UTC) или null.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function update( int $id, array $fields, ?string $expected ) {
		$probe = self::row( $id );
		if ( ! $probe ) {
			return Rest\Base::not_found( 'Заметка не найдена. Обнови страницу.' );
		}
		$node = Nodes::row( $probe['node_id'] );
		if ( ! $node || Nodes::is_hidden( $node ) ) {
			return Db::conflict( 'office_archived', 'Это в архиве. Сначала верни.' );
		}

		$edits_text = array_key_exists( 'title', $fields ) || isset( $fields['content_html'] ) || isset( $fields['content_md'] );
		if ( isset( $fields['is_pinned'] ) && $fields['is_pinned'] && 0 === $node['depth'] ) {
			return Db::bad( 'office_no_pin', 'Заметки проекта не закрепляются: они и так на виду.' );
		}
		if ( $edits_text && null === $expected ) {
			return Db::bad( 'office_need_version', 'Не указана версия заметки (updated_at). Обнови страницу.' );
		}

		global $wpdb;
		$table = Schema::table( 'notes' );

		return Db::transaction(
			static function () use ( $wpdb, $table, $id, $fields, $expected, $edits_text, $node ) {
				$note = self::row( $id, true );
				if ( ! $note ) {
					return Rest\Base::not_found( 'Заметка не найдена. Обнови страницу.' );
				}

				$data = array();
				if ( isset( $fields['is_pinned'] ) ) {
					$data['is_pinned'] = $fields['is_pinned'] ? 1 : 0;
				}

				$changed = false;
				if ( $edits_text ) {
					if ( strcmp( $note['updated_raw'], (string) $expected ) > 0 ) {
						return Db::conflict( 'office_conflict', 'Заметку уже изменили с другого устройства.', array( 'current' => self::shape( $note ) ) );
					}

					$html = isset( $fields['content_html'] ) ? Sanitizer::clean( $fields['content_html'] ) : $note['content_html'];
					if ( Sanitizer::is_blank( $html ) ) {
						return Db::bad( 'office_empty', 'Заметка пустая.' );
					}
					$title = array_key_exists( 'title', $fields ) ? $fields['title'] : $note['title'];
					$md    = isset( $fields['content_md'] ) ? self::clean_md( $fields['content_md'] ) : $note['content_md'];

					$changed = $html !== $note['content_html'] || $title !== $note['title'];
					if ( $changed ) {
						self::keep_revision( $note );
						$data['title']        = $title;
						$data['content_html'] = $html;
						$data['content_md']   = $md;
						$data['content_text'] = Sanitizer::to_text( $html );
						$data['updated_at']   = Schema::now();
					}
				}

				if ( $data ) {
					Db::ok( $wpdb->update( $table, $data, array( 'id' => $id ) ) );
				}
				if ( $changed ) {
					self::sync_files( $id, $data['content_html'], $note['project_id'], $note['node_id'] );
					Nodes::touch( $note['project_id'] );
				}
				return self::get( $id );
			}
		);
	}

	/**
	 * Удаление. Пункты чек-листов теряют ссылку, вставленные файлы остаются у задачи, версии удаляются.
	 *
	 * @param int $id Заметка.
	 * @return array{deleted:bool,id:int}|\WP_Error
	 */
	public static function delete( int $id ) {
		$note = self::row( $id );
		if ( ! $note ) {
			return Rest\Base::not_found( 'Заметка не найдена. Обнови страницу.' );
		}
		$node = Nodes::row( $note['node_id'] );
		if ( ! $node || Nodes::is_hidden( $node ) ) {
			return Db::conflict( 'office_archived', 'Это в архиве. Сначала верни.' );
		}

		global $wpdb;
		$t = array(
			'notes' => Schema::table( 'notes' ),
			'items' => Schema::table( 'checklist_items' ),
			'files' => Schema::table( 'files' ),
			'revs'  => Schema::table( 'note_revisions' ),
		);

		return Db::transaction(
			static function () use ( $wpdb, $t, $id, $note ) {
				Db::ok( $wpdb->query( $wpdb->prepare( "UPDATE {$t['items']} SET note_id = NULL WHERE note_id = %d", $id ) ) );
				Db::ok( $wpdb->query( $wpdb->prepare( "UPDATE {$t['files']} SET note_id = NULL WHERE note_id = %d", $id ) ) );
				Db::ok( $wpdb->query( $wpdb->prepare( "DELETE FROM {$t['revs']} WHERE note_id = %d", $id ) ) );
				Db::ok( $wpdb->query( $wpdb->prepare( "DELETE FROM {$t['notes']} WHERE id = %d", $id ) ) );
				Nodes::touch( $note['project_id'] );
				return array(
					'deleted' => true,
					'id'      => $id,
				);
			}
		);
	}

	/**
	 * Сохранённые версии заметки, новые сверху.
	 *
	 * @param int $id Заметка.
	 * @return list<array<string,mixed>>
	 */
	public static function revisions( int $id ): array {
		global $wpdb;
		$table = Schema::table( 'note_revisions' );
		$rows  = $wpdb->get_results(
			$wpdb->prepare( "SELECT id, title, content_html, content_md, created_at FROM $table WHERE note_id = %d ORDER BY id DESC", $id ),
			ARRAY_A
		);
		return array_map(
			static fn( $r ) => array(
				'id'         => (int) $r['id'],
				'title'      => null === $r['title'] ? null : (string) $r['title'],
				'html'       => (string) $r['content_html'],
				'view'       => Sanitizer::render( (string) $r['content_html'] ),
				'md'         => (string) $r['content_md'],
				'excerpt'    => Sanitizer::excerpt( Sanitizer::to_text( (string) $r['content_html'] ), 120 ),
				'created_at' => Db::iso( $r['created_at'] ),
			),
			$rows ? $rows : array()
		);
	}

	/**
	 * Заметка для ответа API.
	 *
	 * @param array<string,mixed> $row Строка после cast().
	 * @return array<string,mixed>
	 */
	public static function shape( array $row ): array {
		return array(
			'id'         => $row['id'],
			'node_id'    => $row['node_id'],
			'project_id' => $row['project_id'],
			'title'      => $row['title'],
			'html'       => $row['content_html'],
			'view'       => Sanitizer::render( $row['content_html'] ),
			'md'         => $row['content_md'],
			'excerpt'    => Sanitizer::excerpt( $row['content_text'] ),
			'pinned'     => $row['is_pinned'],
			'created_at' => Db::iso( $row['created_raw'] ),
			'updated_at' => Db::iso( $row['updated_raw'] ),
		);
	}

	/**
	 * Закреплённые заметки узла в порядке создания.
	 *
	 * @param list<array<string,mixed>> $notes Заметки из for_node().
	 * @return list<array<string,mixed>>
	 */
	public static function pinned( array $notes ): array {
		return array_values( array_filter( $notes, static fn( $n ) => $n['pinned'] ) );
	}

	/**
	 * Версии, которые хранятся при каждой правке: предыдущее содержимое. Лишние старые удаляются.
	 *
	 * @param array<string,mixed> $note Заметка до правки.
	 */
	private static function keep_revision( array $note ): void {
		global $wpdb;
		$table = Schema::table( 'note_revisions' );
		Db::ok(
			$wpdb->insert(
				$table,
				array(
					'note_id'      => $note['id'],
					'title'        => $note['title'],
					'content_html' => $note['content_html'],
					'content_md'   => $note['content_md'],
					'created_by'   => get_current_user_id(),
					'created_at'   => Schema::now(),
				)
			)
		);
		Db::ok(
			$wpdb->query(
				$wpdb->prepare(
					"DELETE FROM $table WHERE note_id = %d AND id NOT IN (SELECT id FROM (SELECT id FROM $table WHERE note_id = %d ORDER BY id DESC LIMIT %d) keep)",
					$note['id'],
					$note['id'],
					self::KEEP_REVISIONS
				)
			)
		);
	}

	/**
	 * Файлы, на которые ссылаются картинки в тексте, привязываются к заметке («в заметке»), остальные отвязываются.
	 *
	 * @param int    $note_id    Заметка.
	 * @param string $html       Очищенный HTML.
	 * @param int    $project_id Проект.
	 * @param int    $node_id    Узел заметки.
	 */
	private static function sync_files( int $note_id, string $html, int $project_id, int $node_id ): void {
		global $wpdb;
		$files = Schema::table( 'files' );
		$ids   = Sanitizer::file_ids( $html );
		$in    = Db::ids( $ids );
		Db::ok( $wpdb->query( $wpdb->prepare( "UPDATE $files SET note_id = NULL WHERE note_id = %d AND id NOT IN ($in)", $note_id ) ) );
		if ( $ids ) {
			Db::ok( $wpdb->query( $wpdb->prepare( "UPDATE $files SET note_id = %d WHERE id IN ($in) AND project_id = %d AND node_id = %d", $note_id, $project_id, $node_id ) ) );
		}
	}

	/**
	 * Markdown от редактора: без управляющих символов, не длиннее предела.
	 *
	 * @param string $md Текст.
	 */
	private static function clean_md( string $md ): string {
		$md = wp_check_invalid_utf8( $md );
		$md = (string) preg_replace( '/[\x00-\x08\x0B\x0C\x0E-\x1F]/', '', $md );
		return mb_substr( $md, 0, Sanitizer::MAX, 'UTF-8' );
	}

	/**
	 * Типы полей строки; сырое время сохраняется для сравнения версий.
	 *
	 * @param array<string,mixed> $row Строка из базы.
	 * @return array<string,mixed>
	 */
	private static function cast( array $row ): array {
		foreach ( array( 'id', 'project_id', 'node_id', 'position' ) as $key ) {
			$row[ $key ] = (int) $row[ $key ];
		}
		$row['title']        = null === $row['title'] || '' === $row['title'] ? null : (string) $row['title'];
		$row['is_pinned']    = (bool) (int) $row['is_pinned'];
		$row['created_raw']  = (string) $row['created_at'];
		$row['updated_raw']  = (string) $row['updated_at'];
		$row['content_html'] = (string) $row['content_html'];
		$row['content_md']   = (string) $row['content_md'];
		$row['content_text'] = (string) $row['content_text'];
		return $row;
	}
}
