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

	public const TITLE_MAX      = 255;
	public const KEEP_REVISIONS = 10;
	public const TOO_LONG       = 'Текст слишком большой: после очистки он длиннее 1 000 000 знаков. Сократи его.';
	public const SCOPES         = array( 'task', 'wall', 'reference' );

	public const COLS = 'id, scope, project_id, node_id, title, card_type, content_html, content_md, content_text, is_pinned, client_visible, position, section_id, is_favorite, created_by, created_at, updated_at';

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
		$sql   = "SELECT $cols FROM $table WHERE id = %d";
		if ( $locked ) {
			$sql .= ' FOR UPDATE';
		}
		$row = $wpdb->get_row( $wpdb->prepare( $sql, $id ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared -- $sql собран из имён своих таблиц и плейсхолдера.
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
	 * Заметки узла в порядке владелицы (`position`; шаги 3а и 3в плана правок), при равных — по дате создания.
	 *
	 * @param int $node_id Узел.
	 * @return list<array<string,mixed>>
	 */
	public static function for_node( int $node_id ): array {
		global $wpdb;
		$table = Schema::table( 'notes' );
		$cols  = self::COLS;
		$rows  = $wpdb->get_results(
			$wpdb->prepare( "SELECT $cols FROM $table WHERE scope = 'task' AND node_id = %d ORDER BY position, created_at, id", $node_id ),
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
			return Rest\Base::not_found( 'Место для поста не найдено. Обнови страницу.' );
		}
		if ( 1 === $node['depth'] ) {
			return Db::bad( 'office_bad_target', 'Посты есть у проекта и задач, у направления их нет.' );
		}
		if ( Nodes::is_hidden( $node ) ) {
			return Db::conflict( 'office_archived', 'Это в архиве. Сначала верни.' );
		}
		return $node;
	}

	/**
	 * Новая заметка в конце ленты. Заметка задачи и подзадачи сразу видна клиентам проекта (№ 236), заметка проекта скрыта.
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
			return Db::bad( 'office_empty', 'Пост пустой.' );
		}
		if ( Sanitizer::too_big( $html ) ) {
			return Db::bad( 'office_too_long', self::TOO_LONG );
		}

		return Db::transaction(
			static function () use ( $node, $title, $html, $md, $user_id ) {
				$id = self::insert( $node, $title, $html, $md, $user_id, false, array(), $node['depth'] > 0 );
				Nodes::touch( $node['project_id'] );
				return self::get( $id );
			}
		);
	}

	/**
	 * Вставка заметки или карточки без собственной транзакции: её ведёт вызывающий (создание, импорт).
	 * HTML уже очищен; у заметки задачи он не пуст, у карточки может быть пустым.
	 *
	 * @param array<string,mixed> $node    Узел заметки; у карточки справочника id и project_id равны 0.
	 * @param string|null         $title   Заголовок или null.
	 * @param string              $html    Очищенный HTML.
	 * @param string              $md      Markdown от клиента.
	 * @param int                 $user_id Автор.
	 * @param bool                $pinned  Закрепить.
	 * @param array<string,mixed> $card    Для карточки: scope (wall|reference), type, position, section (раздел справочника).
	 * @param bool                $visible Показывать клиентам; посты задач и подзадач (в том числе при импорте) видны, заметки проекта и карточки скрыты.
	 * @return int Id заметки.
	 */
	public static function insert( array $node, ?string $title, string $html, string $md, int $user_id, bool $pinned, array $card = array(), bool $visible = false ): int {
		global $wpdb;
		$table = Schema::table( 'notes' );
		$now   = Schema::now();
		$data  = array(
			'scope'          => $card['scope'] ?? 'task',
			'project_id'     => $node['project_id'] ? $node['project_id'] : null,
			'node_id'        => $node['id'] ? $node['id'] : null,
			'title'          => $title,
			'card_type'      => $card['type'] ?? null,
			'content_html'   => $html,
			'content_md'     => self::clean_md( $md ),
			'content_text'   => Sanitizer::to_text( $html ),
			'is_pinned'      => $pinned ? 1 : 0,
			'client_visible' => $visible && ! $card ? 1 : 0,
			'position'       => $card['position'] ?? self::root_tail( $node, $card ),
			'section_id'     => $card['section'] ?? 0,
			'created_by'     => $user_id,
			'created_at'     => $now,
			'updated_at'     => $now,
		);
		Db::ok( $wpdb->insert( $table, $data ) );
		$id = (int) $wpdb->insert_id;
		if ( $node['project_id'] ) {
			self::sync_files( $id, $html, $node['project_id'], $node['id'] );
		}
		return $id;
	}

	/**
	 * Место новой заметки проекта, задачи или подзадачи: в конец списка. У карточек сводной и справочника своя позиция.
	 *
	 * @param array<string,mixed> $node Узел заметки.
	 * @param array<string,mixed> $card Данные карточки (пусто у заметки).
	 */
	private static function root_tail( array $node, array $card ): int {
		if ( $card || ! $node['id'] ) {
			return 0;
		}
		global $wpdb;
		$table = Schema::table( 'notes' );
		return 1 + (int) $wpdb->get_var( $wpdb->prepare( "SELECT COALESCE(MAX(position), 0) FROM $table WHERE scope = 'task' AND node_id = %d", $node['id'] ) );
	}

	/**
	 * Порядок заметок проекта (перетаскивание и стрелки): то же, что reorder_node(), но только для корня проекта.
	 *
	 * @param int       $project_id Проект.
	 * @param list<int> $ids        Заметки проекта в новом порядке.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function reorder_root( int $project_id, array $ids ) {
		return self::reorder_node( $project_id, $ids, true );
	}

	/**
	 * Порядок заметок узла (проекта, задачи, подзадачи). Список должен совпадать с заметками узла: иначе 409 и страницу надо обновить.
	 *
	 * @param int       $node_id   Узел.
	 * @param list<int> $ids       Заметки узла в новом порядке.
	 * @param bool      $root_only Допустим только корень проекта (старый маршрут `/projects/{id}/notes/reorder`).
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function reorder_node( int $node_id, array $ids, bool $root_only = false ) {
		$node = self::target( $node_id );
		if ( is_wp_error( $node ) ) {
			return $node;
		}
		if ( $root_only && 0 !== (int) $node['depth'] ) {
			return Db::bad( 'office_bad_target', 'Порядок задаётся у заметок проекта.' );
		}
		$given = array_map( 'intval', $ids );

		global $wpdb;
		$table = Schema::table( 'notes' );

		return Db::transaction(
			static function () use ( $wpdb, $table, $node_id, $given ) {
				$existing = array_map( 'intval', $wpdb->get_col( $wpdb->prepare( "SELECT id FROM $table WHERE scope = 'task' AND node_id = %d FOR UPDATE", $node_id ) ) );
				$sorted   = $given;
				sort( $sorted );
				sort( $existing );
				if ( $sorted !== $existing || count( array_unique( $given ) ) !== count( $given ) ) {
					return Db::conflict( 'office_stale', 'Состав постов изменился. Обнови страницу.' );
				}
				foreach ( $given as $i => $id ) {
					Db::ok( $wpdb->update( $table, array( 'position' => $i + 1 ), array( 'id' => $id ), array( '%d' ), array( '%d' ) ) );
				}
				return array( 'ids' => $given );
			}
		);
	}

	/**
	 * Миграция схемы 24: у каждого узла заметки получают позиции 1..n в том порядке, в котором лежали на экране
	 * (`position`, дата создания, id), поэтому порядок не меняется и ничего не теряется.
	 */
	public static function seed_positions(): void {
		global $wpdb;
		$table = Schema::table( 'notes' );
		$rows  = $wpdb->get_results( "SELECT id, node_id, position FROM $table WHERE scope = 'task' ORDER BY node_id, position, created_at, id", ARRAY_A );
		$node  = null;
		$i     = 0;
		foreach ( $rows ? $rows : array() as $row ) {
			if ( $node !== (int) $row['node_id'] ) {
				$node = (int) $row['node_id'];
				$i    = 0;
			}
			++$i;
			if ( (int) $row['position'] !== $i ) {
				$wpdb->update( $table, array( 'position' => $i ), array( 'id' => (int) $row['id'] ), array( '%d' ), array( '%d' ) );
			}
		}
	}

	/**
	 * Все заметки проекта по узлам, в порядке владелицы (`position`). Для экспорта.
	 *
	 * @param int $project_id Проект.
	 * @return array<int,list<array<string,mixed>>>
	 */
	public static function for_project( int $project_id ): array {
		global $wpdb;
		$table = Schema::table( 'notes' );
		$cols  = self::COLS;
		$rows  = $wpdb->get_results(
			$wpdb->prepare( "SELECT $cols FROM $table WHERE scope = 'task' AND project_id = %d ORDER BY node_id, position, created_at, id", $project_id ),
			ARRAY_A
		);
		$out   = array();
		foreach ( $rows ? $rows : array() as $row ) {
			$row                      = self::cast( $row );
			$out[ $row['node_id'] ][] = $row;
		}
		return $out;
	}

	/**
	 * Правка. Заголовок, текст и тип карточки — только с версией, с которой клиент открыл заметку (иначе 409, если на сервере новее).
	 * Закреп версию не проверяет и время правки не меняет.
	 *
	 * @param int                 $id       Заметка или карточка.
	 * @param array<string,mixed> $fields   title (string|null), content_html, content_md, card_type, is_pinned.
	 * @param string|null         $expected updated_at клиента (DATETIME в UTC) или null.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function update( int $id, array $fields, ?string $expected ) {
		$probe = self::row( $id );
		if ( ! $probe ) {
			return Rest\Base::not_found( 'Пост не найден. Обнови страницу.' );
		}
		$is_card = 'task' !== $probe['scope'];
		$node    = null;
		if ( 'reference' !== $probe['scope'] ) {
			$node = Nodes::row( $probe['node_id'] );
			if ( ! $node || Nodes::is_hidden( $node ) ) {
				return Db::conflict( 'office_archived', 'Это в архиве. Сначала верни.' );
			}
		}

		$edits_text = array_key_exists( 'title', $fields ) || isset( $fields['content_html'] ) || isset( $fields['content_md'] ) || isset( $fields['card_type'] );
		if ( ! empty( $fields['is_pinned'] ) && ( $is_card || 0 === $node['depth'] ) ) {
			return Db::bad( 'office_no_pin', $is_card ? 'Карточки не закрепляются.' : 'Посты проекта не закрепляются: они и так на виду.' );
		}
		if ( ! empty( $fields['client_visible'] ) && $is_card ) {
			return Db::bad( 'office_no_client_flag', 'Карточки информации и справочника клиенту не показываются.' );
		}
		if ( isset( $fields['card_type'] ) && ! $is_card ) {
			return Db::bad( 'office_not_card', 'Тип есть только у карточек информации и справочника.' );
		}
		if ( isset( $fields['section_id'] ) ) {
			if ( ! $is_card ) {
				return Db::bad( 'office_not_card', 'Раздел есть только у карточек информации и справочника.' );
			}
			$sec_project = 'wall' === $probe['scope'] ? (int) $probe['project_id'] : null;
			if ( ! Sections::exists( (int) $fields['section_id'], $sec_project ) ) {
				return Db::conflict( 'office_stale', 'Такого раздела нет. Обнови страницу.' );
			}
		}
		if ( $edits_text && null === $expected ) {
			return Db::bad( 'office_need_version', 'Не указана версия поста (updated_at). Обнови страницу.' );
		}

		global $wpdb;
		$table = Schema::table( 'notes' );

		return Db::transaction(
			static function () use ( $wpdb, $table, $id, $fields, $expected, $edits_text, $is_card ) {
				$note = self::row( $id, true );
				if ( ! $note ) {
					return Rest\Base::not_found( 'Пост не найден. Обнови страницу.' );
				}

				$data = array();
				if ( isset( $fields['is_pinned'] ) ) {
					$data['is_pinned'] = $fields['is_pinned'] ? 1 : 0;
				}
				if ( isset( $fields['client_visible'] ) ) {
					$data['client_visible'] = $fields['client_visible'] ? 1 : 0;
				}
				if ( isset( $fields['section_id'] ) && (int) $fields['section_id'] !== $note['section_id'] ) {
					$data['section_id'] = (int) $fields['section_id'];
				}

				$changed = false;
				if ( $edits_text ) {
					if ( strcmp( $note['updated_raw'], (string) $expected ) > 0 ) {
						return Db::conflict( 'office_conflict', 'Пост уже изменили с другого устройства.', array( 'current' => self::shape( $note ) ) );
					}

					$html = isset( $fields['content_html'] ) ? Sanitizer::clean( $fields['content_html'] ) : $note['content_html'];
					if ( ! $is_card && Sanitizer::is_blank( $html ) ) {
						return Db::bad( 'office_empty', 'Пост пустой.' );
					}
					if ( Sanitizer::too_big( $html ) ) {
						return Db::bad( 'office_too_long', self::TOO_LONG );
					}
					$title = array_key_exists( 'title', $fields ) ? $fields['title'] : $note['title'];
					if ( $is_card && null === $title ) {
						return Db::bad( 'office_title_required', 'У карточки должен быть заголовок.' );
					}
					$md   = isset( $fields['content_md'] ) ? self::clean_md( $fields['content_md'] ) : $note['content_md'];
					$type = $fields['card_type'] ?? $note['card_type'];

					$text_changed = $html !== $note['content_html'] || $title !== $note['title'];
					$changed      = $text_changed || $type !== $note['card_type'];
					if ( $text_changed ) {
						self::keep_revision( $note );
						$data['title']        = $title;
						$data['content_html'] = $html;
						$data['content_md']   = $md;
						$data['content_text'] = Sanitizer::to_text( $html );
					}
					if ( $changed ) {
						$data['card_type']  = $type;
						$data['updated_at'] = Schema::now();
					}
				}

				if ( $data ) {
					Db::ok( $wpdb->update( $table, $data, array( 'id' => $id ) ) );
				}
				if ( $changed && $note['project_id'] ) {
					if ( isset( $data['content_html'] ) ) {
						self::sync_files( $id, $data['content_html'], $note['project_id'], $note['node_id'] );
					}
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
			return Rest\Base::not_found( 'Пост не найден. Обнови страницу.' );
		}
		if ( 'reference' !== $note['scope'] ) {
			$node = Nodes::row( $note['node_id'] );
			if ( ! $node || Nodes::is_hidden( $node ) ) {
				return Db::conflict( 'office_archived', 'Это в архиве. Сначала верни.' );
			}
		}

		global $wpdb;
		$t = array(
			'notes' => Schema::table( 'notes' ),
			'items' => Schema::table( 'checklist_items' ),
			'files' => Schema::table( 'files' ),
			'revs'  => Schema::table( 'note_revisions' ),
		);

		$result = Db::transaction(
			static function () use ( $wpdb, $t, $id, $note ) {
				Db::ok( $wpdb->query( $wpdb->prepare( "UPDATE {$t['items']} SET note_id = NULL WHERE note_id = %d", $id ) ) );
				$tokens = array();
				if ( 'wall' === $note['scope'] ) {
					// У корня проекта нет списка файлов, поэтому картинки карточки сводной уходят вместе с ней.
					$tokens = $wpdb->get_col( $wpdb->prepare( "SELECT token FROM {$t['files']} WHERE note_id = %d", $id ) );
					Db::ok( $wpdb->query( $wpdb->prepare( "DELETE FROM {$t['files']} WHERE note_id = %d", $id ) ) );
				} else {
					Db::ok( $wpdb->query( $wpdb->prepare( "UPDATE {$t['files']} SET note_id = NULL WHERE note_id = %d", $id ) ) );
				}
				Db::ok( $wpdb->query( $wpdb->prepare( "DELETE FROM {$t['revs']} WHERE note_id = %d", $id ) ) );
				Db::ok( $wpdb->query( $wpdb->prepare( "DELETE FROM {$t['notes']} WHERE id = %d", $id ) ) );
				Nodes::touch( $note['project_id'] );
				return array(
					'deleted' => true,
					'id'      => $id,
					'tokens'  => $tokens,
				);
			}
		);
		if ( is_wp_error( $result ) ) {
			return $result;
		}
		Files::unlink_tokens( $result['tokens'] );
		unset( $result['tokens'] );
		return $result;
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
	 * Имя автора поста.
	 *
	 * @param int $user_id Пользователь.
	 */
	private static function author_name( int $user_id ): string {
		static $names = array();
		if ( ! isset( $names[ $user_id ] ) ) {
			$user              = $user_id > 0 ? get_userdata( $user_id ) : false;
			$names[ $user_id ] = Text::person( $user );
		}
		return $names[ $user_id ];
	}

	/**
	 * Заметка для ответа API.
	 *
	 * @param array<string,mixed> $row Строка после cast().
	 * @return array<string,mixed>
	 */
	public static function shape( array $row ): array {
		$out = array(
			'id'             => $row['id'],
			'scope'          => $row['scope'],
			'node_id'        => $row['node_id'] ? $row['node_id'] : null,
			'project_id'     => $row['project_id'] ? $row['project_id'] : null,
			'title'          => $row['title'],
			'card_type'      => $row['card_type'],
			'position'       => $row['position'],
			'html'           => $row['content_html'],
			'view'           => Sanitizer::render( $row['content_html'] ),
			'excerpt'        => Sanitizer::excerpt( $row['content_text'] ),
			'pinned'         => $row['is_pinned'],
			'client_visible' => $row['client_visible'],
			'author'         => self::author_name( (int) ( $row['created_by'] ?? 0 ) ),
			'created_at'     => Db::iso( $row['created_raw'] ),
			'updated_at'     => Db::iso( $row['updated_raw'] ),
		);
		// Markdown для обмена и сравнения версий нужен только владелице: клиент получает очищенный HTML, а Markdown мог разойтись с ним.
		if ( office_can_manage() ) {
			$out['md'] = $row['content_md'];
		}
		if ( 'reference' === $row['scope'] || 'wall' === $row['scope'] ) {
			$out['section_id'] = $row['section_id'];
		}
		if ( 'reference' === $row['scope'] ) {
			$out['favorite'] = $row['is_favorite'];
		}
		return $out;
	}

	/**
	 * Заметки, которые видит пользователь: office_manage — все, клиент — только отмеченные «виден клиенту».
	 *
	 * @param list<array<string,mixed>> $notes   Заметки из for_node() (формат shape()).
	 * @param int                       $user_id Пользователь.
	 * @return list<array<string,mixed>>
	 */
	public static function visible_to( array $notes, int $user_id ): array {
		if ( office_can_manage( $user_id ) ) {
			return $notes;
		}
		return array_values( array_filter( $notes, static fn( $n ) => 'task' === $n['scope'] && ! empty( $n['client_visible'] ) ) );
	}

	/**
	 * Сколько заметок откроется клиенту в каждом проекте: отмеченные «виден клиенту», кроме лежащих в архиве и в скрытых от клиентов узлах.
	 *
	 * @param int[] $project_ids Проекты.
	 * @return array<int,int> project_id => число заметок (нули не возвращаются).
	 */
	public static function open_counts( array $project_ids ): array {
		$project_ids = array_values( array_filter( array_map( 'intval', $project_ids ) ) );
		if ( ! $project_ids ) {
			return array();
		}
		global $wpdb;
		$table  = Schema::table( 'notes' );
		$in     = Db::ids( $project_ids );
		$rows   = $wpdb->get_results( "SELECT project_id, node_id, COUNT(*) AS n FROM $table WHERE scope = 'task' AND client_visible = 1 AND project_id IN ($in) GROUP BY project_id, node_id", ARRAY_A );
		$hidden = Search::hidden_ids() + Nodes::client_closed_ids( $project_ids );
		$out    = array();
		foreach ( $rows ? $rows : array() as $row ) {
			if ( isset( $hidden[ (int) $row['node_id'] ] ) ) {
				continue;
			}
			$out[ (int) $row['project_id'] ] = ( $out[ (int) $row['project_id'] ] ?? 0 ) + (int) $row['n'];
		}
		return $out;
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
	 * Markdown от редактора: без невидимых управляющих символов и картинок не из файлов приложения (в HTML очистка их убрала),
	 * не длиннее предела.
	 *
	 * @param string $md Текст.
	 */
	private static function clean_md( string $md ): string {
		return Sanitizer::clean_md( $md, Sanitizer::MAX );
	}

	/**
	 * Типы полей строки; сырое время сохраняется для сравнения версий.
	 *
	 * @param array<string,mixed> $row Строка из базы.
	 * @return array<string,mixed>
	 */
	public static function cast( array $row ): array {
		foreach ( array( 'id', 'project_id', 'node_id', 'position' ) as $key ) {
			$row[ $key ] = (int) $row[ $key ];
		}
		$row['section_id']     = (int) ( $row['section_id'] ?? 0 );
		$row['is_favorite']    = (bool) (int) ( $row['is_favorite'] ?? 0 );
		$row['scope']          = (string) $row['scope'];
		$row['card_type']      = null === $row['card_type'] || '' === $row['card_type'] ? null : (string) $row['card_type'];
		$row['title']          = null === $row['title'] || '' === $row['title'] ? null : (string) $row['title'];
		$row['is_pinned']      = (bool) (int) $row['is_pinned'];
		$row['client_visible'] = (bool) (int) ( $row['client_visible'] ?? 0 );
		$row['created_raw']    = (string) $row['created_at'];
		$row['updated_raw']    = (string) $row['updated_at'];
		$row['content_html']   = (string) $row['content_html'];
		$row['content_md']     = (string) $row['content_md'];
		$row['content_text']   = (string) $row['content_text'];
		return $row;
	}
}
