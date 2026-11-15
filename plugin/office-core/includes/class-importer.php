<?php
/**
 * Импорт структуры из Markdown-обмена (ТЗ, раздел 8): сервер проверяет готовую структуру и создаёт всё одной транзакцией.
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

// phpcs:disable WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- свои таблицы, имена из Schema::table().

/**
 * Markdown разбирает браузер; сюда приходит дерево с HTML заметок. Существующее не меняется.
 */
final class Importer {

	public const MAX_NODES   = 1000;
	public const MAX_NOTES   = 500;
	public const MAX_ITEMS   = 2000;
	public const MAX_CARDS   = 200;
	public const MAX_PROMPTS = 300;

	/**
	 * Создаёт содержимое в узле назначения.
	 *
	 * @param int   $dest_id Узел назначения: проект, направление, задача или подзадача.
	 * @param mixed $content Структура: notes, checklists, children, у проекта ещё cards (карточки сводной), у задачи — prompts (доска промтов).
	 * @param int   $user_id Автор.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function run( int $dest_id, mixed $content, int $user_id ) {
		$dest = Nodes::row( $dest_id );
		if ( ! $dest ) {
			return Rest\Base::not_found( 'Место назначения не найдено. Обнови страницу.' );
		}
		if ( Nodes::is_hidden( $dest ) ) {
			return Db::conflict( 'office_archived', 'Место назначения в архиве. Сначала верни.' );
		}

		$budget = array(
			'nodes'   => 0,
			'notes'   => 0,
			'items'   => 0,
			'cards'   => 0,
			'prompts' => 0,
			'skipped' => 0,
		);
		$plan   = self::plan( $content, $dest['depth'], $budget );
		if ( is_wp_error( $plan ) ) {
			return $plan;
		}
		if ( $plan['cards'] && Wall::count( 'wall', $dest['id'] ) + count( $plan['cards'] ) > Wall::MAX_CARDS ) {
			return Db::conflict( 'office_too_many', sprintf( 'На стене не больше %d карточек.', Wall::MAX_CARDS ) );
		}
		if ( $plan['prompts'] && Prompts::count( $dest['id'] ) + count( $plan['prompts'] ) > Prompts::MAX_ITEMS ) {
			return Db::conflict( 'office_too_many', sprintf( 'На доске не больше %d промтов.', Prompts::MAX_ITEMS ) );
		}

		global $wpdb;
		$state = array(
			'created'  => array(
				'directions' => 0,
				'tasks'      => 0,
				'notes'      => 0,
				'cards'      => 0,
				'checklists' => 0,
				'items'      => 0,
				'prompts'    => 0,
			),
			'unlinked' => 0,
			'user'     => $user_id,
			'now'      => Schema::now(),
		);

		$result = Db::transaction(
			static function () use ( $wpdb, $plan, $dest, &$state ) {
				self::write( $wpdb, $plan, $dest, $state, true );
				Nodes::touch( $dest['project_id'] );
				return true;
			}
		);
		if ( is_wp_error( $result ) ) {
			return $result;
		}

		return array(
			'created'  => $state['created'],
			'unlinked' => $state['unlinked'],
			'skipped'  => $budget['skipped'],
			'url'      => Nodes::url( $dest ),
		);
	}

	/**
	 * Проверяет и очищает структуру. Ничего не пишет в базу.
	 *
	 * @param mixed             $c      Часть структуры.
	 * @param int               $depth  Глубина узла, которому принадлежит часть.
	 * @param array<string,int> $budget Счётчики.
	 * @return array<string,mixed>|\WP_Error
	 */
	private static function plan( mixed $c, int $depth, array &$budget ) {
		if ( ! is_array( $c ) ) {
			return self::bad( 'Структура не разобрана.' );
		}
		$out = array(
			'notes'      => array(),
			'cards'      => array(),
			'checklists' => array(),
			'prompts'    => array(),
			'children'   => array(),
		);

		$notes = $c['notes'] ?? array();
		if ( ! is_array( $notes ) ) {
			return self::bad( 'Посты: ожидается список.' );
		}
		if ( $notes && 1 === $depth ) {
			return self::bad( 'У направления заметок нет.' );
		}
		foreach ( $notes as $note ) {
			if ( ! is_array( $note ) ) {
				return self::bad( 'Пост не разобран.' );
			}
			$title = self::title( $note['title'] ?? null, true );
			if ( is_wp_error( $title ) ) {
				return $title;
			}
			$html = Sanitizer::clean( is_string( $note['html'] ?? null ) ? $note['html'] : '' );
			if ( strlen( $html ) > Sanitizer::MAX ) {
				return self::bad( 'Пост слишком большой.' );
			}
			if ( Sanitizer::is_blank( $html ) ) {
				++$budget['skipped'];
				continue;
			}
			if ( ++$budget['notes'] > self::MAX_NOTES ) {
				return self::bad( sprintf( 'За один раз можно создать не больше %d заметок.', self::MAX_NOTES ) );
			}
			$out['notes'][] = array(
				'title'  => $title,
				'pinned' => $depth >= 2 && ! empty( $note['pinned'] ),
				'html'   => $html,
				'md'     => is_string( $note['md'] ?? null ) ? $note['md'] : '',
			);
		}

		$cards = $c['cards'] ?? array();
		if ( ! is_array( $cards ) ) {
			return self::bad( 'Карточки: ожидается список.' );
		}
		if ( $cards && 0 !== $depth ) {
			return self::bad( 'Карточки информации есть только у проекта.' );
		}
		foreach ( $cards as $card ) {
			if ( ! is_array( $card ) ) {
				return self::bad( 'Карточка не разобрана.' );
			}
			$title = self::title( $card['title'] ?? null, false );
			if ( is_wp_error( $title ) ) {
				return $title;
			}
			$type = $card['type'] ?? 'data';
			if ( ! in_array( $type, Card_Tags::slugs(), true ) ) {
				return self::bad( 'Такого тега нет.' );
			}
			$html = Sanitizer::clean( is_string( $card['html'] ?? null ) ? $card['html'] : '' );
			if ( strlen( $html ) > Sanitizer::MAX ) {
				return self::bad( 'Карточка слишком большая.' );
			}
			if ( ++$budget['cards'] > self::MAX_CARDS ) {
				return self::bad( sprintf( 'За один раз можно создать не больше %d карточек.', self::MAX_CARDS ) );
			}
			$out['cards'][] = array(
				'title' => $title,
				'type'  => $type,
				'html'  => $html,
				'md'    => is_string( $card['md'] ?? null ) ? $card['md'] : '',
			);
		}

		$prompts = $c['prompts'] ?? array();
		if ( ! is_array( $prompts ) ) {
			return self::bad( 'Промты: ожидается список.' );
		}
		if ( $prompts && $depth < 2 ) {
			return self::bad( 'Доска промтов есть только у задач и подзадач.' );
		}
		if ( count( $prompts ) > Prompts::MAX_ITEMS ) {
			return self::bad( sprintf( 'На доске не больше %d промтов.', Prompts::MAX_ITEMS ) );
		}
		foreach ( $prompts as $prompt ) {
			if ( ! is_array( $prompt ) ) {
				return self::bad( 'Промт не разобран.' );
			}
			$title = self::title( $prompt['title'] ?? null, false );
			if ( is_wp_error( $title ) ) {
				return $title;
			}
			$kind = $prompt['kind'] ?? 'private';
			if ( ! in_array( $kind, Prompts::KINDS, true ) ) {
				return self::bad( 'Вид промта не распознан.' );
			}
			$text = Prompts::clean_text( $prompt['text'] ?? '' );
			if ( Text::length( $text ) > Prompts::TEXT_MAX ) {
				return self::bad( sprintf( 'Промт «%s» длиннее %d знаков.', mb_substr( $title, 0, 40, 'UTF-8' ), Prompts::TEXT_MAX ) );
			}
			if ( ++$budget['prompts'] > self::MAX_PROMPTS ) {
				return self::bad( sprintf( 'За один раз можно создать не больше %d промтов.', self::MAX_PROMPTS ) );
			}
			$improved         = ! empty( $prompt['improved'] );
			$out['prompts'][] = array(
				'title'    => $title,
				'kind'     => $kind,
				'text'     => $text,
				'used'     => $improved || ! empty( $prompt['used'] ),
				'improved' => $improved,
			);
		}

		$lists = $c['checklists'] ?? array();
		if ( ! is_array( $lists ) ) {
			return self::bad( 'Чек-листы: ожидается список.' );
		}
		if ( $lists && 1 === $depth ) {
			return self::bad( 'Чек-листы есть у проектов, задач и подзадач.' );
		}
		foreach ( $lists as $list ) {
			if ( ! is_array( $list ) || ! is_array( $list['items'] ?? array() ) ) {
				return self::bad( 'Чек-лист не разобран.' );
			}
			$title = self::title( $list['title'] ?? null, true );
			if ( is_wp_error( $title ) ) {
				return $title;
			}
			$items = array();
			foreach ( $list['items'] ?? array() as $item ) {
				if ( ! is_array( $item ) ) {
					return self::bad( 'Пункт чек-листа не разобран.' );
				}
				$text = Text::line( $item['text'] ?? null );
				if ( '' === $text ) {
					++$budget['skipped'];
					continue;
				}
				if ( Text::length( $text ) > Checklists::TEXT_MAX ) {
					return self::bad( sprintf( 'Пункт чек-листа длиннее %d знаков.', Checklists::TEXT_MAX ) );
				}
				if ( ++$budget['items'] > self::MAX_ITEMS ) {
					return self::bad( sprintf( 'За один раз можно создать не больше %d пунктов.', self::MAX_ITEMS ) );
				}
				$link    = Text::line( $item['note_title'] ?? null );
				$items[] = array(
					'text'       => $text,
					'done'       => ! empty( $item['done'] ),
					'note_title' => '' === $link ? null : $link,
				);
			}
			$out['checklists'][] = array(
				'title' => $title ?? Checklists::DEFAULT,
				'items' => $items,
			);
		}

		$children = $c['children'] ?? array();
		if ( ! is_array( $children ) ) {
			return self::bad( 'Вложенное: ожидается список.' );
		}
		foreach ( $children as $child ) {
			if ( ! is_array( $child ) ) {
				return self::bad( 'Узел не разобран.' );
			}
			$child_depth = $depth + 1;
			if ( $child_depth > Nodes::MAX_DEPTH ) {
				return self::bad( 'Слишком глубокая вложенность.' );
			}
			$title = self::title( $child['title'] ?? null, false );
			if ( is_wp_error( $title ) ) {
				return $title;
			}
			if ( ++$budget['nodes'] > self::MAX_NODES ) {
				return self::bad( sprintf( 'За один раз можно создать не больше %d задач и направлений.', self::MAX_NODES ) );
			}
			$part = self::plan( $child, $child_depth, $budget );
			if ( is_wp_error( $part ) ) {
				return $part;
			}
			$status = $child['status'] ?? 'none';
			$flag   = $child['flag'] ?? 'none';
			if ( $child_depth >= 2 ) {
				if ( ! in_array( $status, Projects::STATUSES, true ) || ( 'none' !== $flag && ! in_array( $flag, Nodes::FLAGS, true ) ) ) {
					return self::bad( 'Статус или метка не распознаны.' );
				}
			} else {
				$status = null;
				$flag   = null;
			}
			$out['children'][] = $part + array(
				'title'  => $title,
				'status' => $status,
				'flag'   => $flag,
				'pinned' => $child_depth >= 2 && ! empty( $child['pinned'] ),
			);
		}
		return $out;
	}

	/**
	 * Название: одной строкой, не длиннее предела. Пустое допустимо только у заметок и чек-листов.
	 *
	 * @param mixed $value    Значение от клиента.
	 * @param bool  $optional Можно ли пустое.
	 * @return string|null|\WP_Error
	 */
	private static function title( mixed $value, bool $optional ) {
		$title = Text::line( $value );
		if ( '' === $title ) {
			return $optional ? null : self::bad( 'У строки нет названия.' );
		}
		if ( Text::length( $title ) > Nodes::TITLE_MAX ) {
			return self::bad( sprintf( 'Название длиннее %d знаков: «%s…».', Nodes::TITLE_MAX, mb_substr( $title, 0, 40, 'UTF-8' ) ) );
		}
		return $title;
	}

	/**
	 * Пишет заметки, чек-листы, промты доски и дочерние узлы части структуры под узлом $owner.
	 *
	 * @param \wpdb               $wpdb  База.
	 * @param array<string,mixed> $part  Часть плана.
	 * @param array<string,mixed> $owner Узел-владелец (строка из базы).
	 * @param array<string,mixed> $state Счётчики и общие данные.
	 * @param bool                $dest  Это место назначения (у него могут быть свои заметки и чек-листы).
	 */
	private static function write( \wpdb $wpdb, array $part, array $owner, array &$state, bool $dest ): void {
		$notes_t = Schema::table( 'notes' );
		$lists_t = Schema::table( 'checklists' );
		$items_t = Schema::table( 'checklist_items' );
		$nodes_t = Schema::table( 'nodes' );

		$titles = array();
		// У чек-листа проекта ссылок на посты нет: такой пункт остаётся текстом со стрелкой.
		if ( $dest && $part['checklists'] && 0 !== $owner['depth'] ) {
			$rows = $wpdb->get_results(
				$wpdb->prepare( "SELECT id, title FROM $notes_t WHERE scope = 'task' AND node_id = %d AND title IS NOT NULL ORDER BY created_at, id", $owner['id'] ),
				ARRAY_A
			);
			foreach ( $rows ? $rows : array() as $row ) {
				$titles[ (string) $row['title'] ] ??= (int) $row['id'];
			}
		}
		$fresh = array();
		foreach ( $part['notes'] as $note ) {
			$id = Notes::insert( $owner, $note['title'], $note['html'], $note['md'], $state['user'], $note['pinned'] );
			++$state['created']['notes'];
			if ( null !== $note['title'] ) {
				$fresh[ $note['title'] ] ??= $id;
			}
		}
		$titles = 0 === $owner['depth'] ? array() : $fresh + $titles;

		if ( $dest && $part['cards'] ) {
			$pos = Wall::tail( 'wall', $owner['id'] );
			foreach ( $part['cards'] as $card ) {
				Notes::insert(
					$owner,
					$card['title'],
					$card['html'],
					$card['md'],
					$state['user'],
					false,
					array(
						'scope'    => 'wall',
						'type'     => $card['type'],
						'position' => $pos++,
					)
				);
				++$state['created']['cards'];
			}
		}

		$list_pos = (int) $wpdb->get_var( $wpdb->prepare( "SELECT COALESCE(MAX(position), 0) FROM $lists_t WHERE node_id = %d", $owner['id'] ) );
		foreach ( $part['checklists'] as $list ) {
			Db::ok(
				$wpdb->insert(
					$lists_t,
					array(
						'node_id'    => $owner['id'],
						'title'      => $list['title'],
						'position'   => ++$list_pos,
						'created_at' => $state['now'],
						'updated_at' => $state['now'],
					)
				)
			);
			$list_id = (int) $wpdb->insert_id;
			++$state['created']['checklists'];
			$pos = 0;
			foreach ( $list['items'] as $item ) {
				$text    = $item['text'];
				$note_id = null;
				if ( null !== $item['note_title'] ) {
					$note_id = $titles[ $item['note_title'] ] ?? null;
					if ( null === $note_id ) {
						$text = Text::line( $text . ' → пост «' . $item['note_title'] . '»' );
						$text = mb_substr( $text, 0, Checklists::TEXT_MAX, 'UTF-8' );
						++$state['unlinked'];
					}
				}
				$row = array(
					'checklist_id' => $list_id,
					'text'         => $text,
					'is_done'      => $item['done'] ? 1 : 0,
					'position'     => ++$pos,
					'created_at'   => $state['now'],
					'updated_at'   => $state['now'],
				);
				if ( $item['done'] ) {
					$row['done_at'] = $state['now'];
				}
				if ( null !== $note_id ) {
					$row['note_id'] = $note_id;
				}
				Db::ok( $wpdb->insert( $items_t, $row ) );
				++$state['created']['items'];
			}
		}

		if ( $part['prompts'] ) {
			$pos = Prompts::tail( $owner['id'] );
			foreach ( $part['prompts'] as $prompt ) {
				Db::ok(
					$wpdb->insert(
						Schema::table( 'prompt_items' ),
						array(
							'node_id'     => $owner['id'],
							'kind'        => $prompt['kind'],
							'title'       => $prompt['title'],
							'text'        => $prompt['text'],
							'is_used'     => $prompt['used'] ? 1 : 0,
							'used_at'     => $prompt['used'] ? $state['now'] : null,
							'is_improved' => $prompt['improved'] ? 1 : 0,
							'improved_at' => $prompt['improved'] ? $state['now'] : null,
							'note'        => '',
							'position'    => $pos++,
							'created_at'  => $state['now'],
							'updated_at'  => $state['now'],
						)
					)
				);
				++$state['created']['prompts'];
			}
			Db::ok( $wpdb->update( $nodes_t, array( 'has_board' => 1 ), array( 'id' => $owner['id'] ), array( '%d' ), array( '%d' ) ) );
		}

		$position = (int) $wpdb->get_var( $wpdb->prepare( "SELECT COALESCE(MAX(position), 0) FROM $nodes_t WHERE parent_id = %d", $owner['id'] ) );
		foreach ( $part['children'] as $child ) {
			$depth = $owner['depth'] + 1;
			$row   = array(
				'project_id'  => $owner['project_id'],
				'parent_id'   => $owner['id'],
				'depth'       => $depth,
				'title'       => $child['title'],
				'position'    => ++$position,
				'is_archived' => 0,
				'created_by'  => $state['user'],
				'created_at'  => $state['now'],
				'updated_at'  => $state['now'],
			);
			if ( $depth >= 2 ) {
				$row['status'] = $child['status'];
				if ( 'none' !== $child['flag'] ) {
					$row['flag'] = $child['flag'];
				}
				if ( ! empty( $child['pinned'] ) ) {
					$row['is_pinned'] = 1;
				}
			}
			if ( 2 === $depth ) {
				$row['board_position'] = Nodes::board_tail( (int) $owner['project_id'], (string) $child['status'] );
			}
			Db::ok( $wpdb->insert( $nodes_t, $row ) );
			$new_id = (int) $wpdb->insert_id;
			if ( 1 === $depth ) {
				++$state['created']['directions'];
			} else {
				++$state['created']['tasks'];
			}
			self::write(
				$wpdb,
				$child,
				array(
					'id'         => $new_id,
					'project_id' => $owner['project_id'],
					'depth'      => $depth,
				),
				$state,
				false
			);
		}
	}

	/**
	 * Ошибка 400.
	 *
	 * @param string $message Сообщение.
	 */
	private static function bad( string $message ): \WP_Error {
		return Db::bad( 'office_bad_import', $message );
	}
}
