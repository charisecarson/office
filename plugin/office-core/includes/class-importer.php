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

	/**
	 * Создаёт содержимое в узле назначения.
	 *
	 * @param int   $dest_id Узел назначения: проект, направление, задача или подзадача.
	 * @param mixed $content Структура: notes, children (checklists игнорируются: чек-листы в импорт не входят), у проекта ещё cards (карточки сводной).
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
			'skipped' => 0,
		);
		$plan   = self::plan( $content, $dest['depth'], $budget );
		if ( is_wp_error( $plan ) ) {
			return $plan;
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
			),
			'unlinked' => 0,
			'skipped'  => 0,
			'user'     => $user_id,
			'now'      => Schema::now(),
		);

		$result = Db::transaction(
			static function () use ( $wpdb, $plan, $dest, &$state ) {
				$err = self::write( $wpdb, $plan, $dest, $state, true );
				if ( is_wp_error( $err ) ) {
					return $err;
				}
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
			'skipped'  => $budget['skipped'] + $state['skipped'],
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
			$section = is_string( $card['section'] ?? null ) ? Text::line( $card['section'] ) : '';
			if ( Text::length( $section ) > Sections::NAME_MAX ) {
				$section = mb_substr( $section, 0, Sections::NAME_MAX );
			}
			$out['cards'][] = array(
				'title'   => $title,
				'type'    => $type,
				'section' => $section,
				'html'    => $html,
				'md'      => is_string( $card['md'] ?? null ) ? $card['md'] : '',
			);
		}

		// Чек-листы в импорт не входят (ТЗ, 11.6; DECISIONS № 429): единый чек-лист проекта ведётся только на сайте.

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
	 * Пишет заметки, чек-листы и дочерние узлы части структуры под узлом $owner.
	 *
	 * @param \wpdb               $wpdb  База.
	 * @param array<string,mixed> $part  Часть плана.
	 * @param array<string,mixed> $owner Узел-владелец (строка из базы).
	 * @param array<string,mixed> $state Счётчики и общие данные.
	 * @param bool                $dest  Это место назначения (у него могут быть свои заметки и чек-листы).
	 */
	/**
	 * Ключ сравнения названий/текстов при сверке дублей: без крайних пробелов, схлопнутые пробелы, нижний регистр.
	 *
	 * @param string $value Строка.
	 */
	private static function key( string $value ): string {
		return mb_strtolower( trim( (string) preg_replace( '/\s+/u', ' ', $value ) ), 'UTF-8' );
	}

	private static function write( \wpdb $wpdb, array $part, array $owner, array &$state, bool $dest ) {
		$nodes_t = Schema::table( 'nodes' );
		$notes_t = Schema::table( 'notes' );

		if ( $part['notes'] ) {
			$existing_notes = (array) $wpdb->get_results(
				$wpdb->prepare( "SELECT title, content_text FROM $notes_t WHERE scope = 'task' AND node_id = %d", (int) $owner['id'] ),
				ARRAY_A
			);
			$have_titles    = array();
			$have_texts     = array();
			foreach ( $existing_notes as $en ) {
				$et = self::key( (string) ( $en['title'] ?? '' ) );
				if ( '' !== $et ) {
					$have_titles[ $et ] = true;
				} else {
					$ex = self::key( (string) ( $en['content_text'] ?? '' ) );
					if ( '' !== $ex ) {
						$have_texts[ $ex ] = true;
					}
				}
			}
			foreach ( $part['notes'] as $note ) {
				$nt = self::key( (string) ( $note['title'] ?? '' ) );
				if ( '' !== $nt ) {
					if ( isset( $have_titles[ $nt ] ) ) {
						++$state['skipped'];
						continue;
					}
					$have_titles[ $nt ] = true;
				} else {
					$nx = self::key( Sanitizer::to_text( $note['html'] ) );
					if ( '' !== $nx && isset( $have_texts[ $nx ] ) ) {
						++$state['skipped'];
						continue;
					}
					if ( '' !== $nx ) {
						$have_texts[ $nx ] = true;
					}
				}
				Notes::insert( $owner, $note['title'], $note['html'], $note['md'], $state['user'], $note['pinned'], array(), $owner['depth'] > 0 );
				++$state['created']['notes'];
			}
		}

		if ( $dest && $part['cards'] ) {
			$existing_cards = (array) $wpdb->get_col(
				$wpdb->prepare( "SELECT title FROM $notes_t WHERE scope = 'wall' AND project_id = %d", (int) $owner['id'] )
			);
			$have_cards     = array();
			foreach ( $existing_cards as $ct ) {
				$ck = self::key( (string) $ct );
				if ( '' !== $ck ) {
					$have_cards[ $ck ] = true;
				}
			}
			$new_cards = array();
			foreach ( $part['cards'] as $card ) {
				$ck = self::key( (string) $card['title'] );
				if ( isset( $have_cards[ $ck ] ) ) {
					++$state['skipped'];
					continue;
				}
				$have_cards[ $ck ] = true;
				$new_cards[]       = $card;
			}
			if ( $new_cards ) {
				if ( count( $existing_cards ) + count( $new_cards ) > Wall::MAX_CARDS ) {
					return Db::conflict( 'office_too_many', sprintf( 'На стене не больше %d карточек.', Wall::MAX_CARDS ) );
				}
				$names   = array_values( array_filter( array_column( $new_cards, 'section' ) ) );
				$sec_map = $names ? Sections::ensure_names( (int) $owner['id'], $names ) : array();
				$pos     = Wall::tail( 'wall', $owner['id'] );
				foreach ( $new_cards as $card ) {
					$sec_id = '' !== $card['section'] ? ( $sec_map[ Sections::key( $card['section'] ) ] ?? 0 ) : 0;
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
							'section'  => $sec_id,
						)
					);
					++$state['created']['cards'];
				}
			}
		}

		if ( $part['children'] ) {
			$existing_nodes = (array) $wpdb->get_results(
				$wpdb->prepare( "SELECT id, title FROM $nodes_t WHERE parent_id = %d AND is_archived = 0", (int) $owner['id'] ),
				ARRAY_A
			);
			$have_children  = array();
			foreach ( $existing_nodes as $en ) {
				$ek = self::key( (string) $en['title'] );
				if ( '' !== $ek && ! isset( $have_children[ $ek ] ) ) {
					$have_children[ $ek ] = (int) $en['id'];
				}
			}
			$position = (int) $wpdb->get_var( $wpdb->prepare( "SELECT COALESCE(MAX(position), 0) FROM $nodes_t WHERE parent_id = %d", $owner['id'] ) );
			foreach ( $part['children'] as $child ) {
				$depth = $owner['depth'] + 1;
				$ck    = self::key( (string) $child['title'] );
				if ( isset( $have_children[ $ck ] ) ) {
					++$state['skipped'];
					$target_id = $have_children[ $ck ];
				} else {
					$row = array(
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
					$target_id            = (int) $wpdb->insert_id;
					$have_children[ $ck ] = $target_id;
					if ( 1 === $depth ) {
						++$state['created']['directions'];
					} else {
						++$state['created']['tasks'];
					}
				}
				$err = self::write(
					$wpdb,
					$child,
					array(
						'id'         => $target_id,
						'project_id' => $owner['project_id'],
						'depth'      => $depth,
					),
					$state,
					false
				);
				if ( is_wp_error( $err ) ) {
					return $err;
				}
			}
		}
		return null;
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
