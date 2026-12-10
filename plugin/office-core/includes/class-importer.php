<?php
/**
 * Импорт структуры из Markdown-обмена (ТЗ, раздел 8): сервер сверяет с существующими узлами (apply=false)
 * и создаёт/обновляет всё одной транзакцией (apply=true).
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

// phpcs:disable WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- свои таблицы, имена из Schema::table().

/**
 * Markdown разбирает браузер; сюда приходит дерево с HTML заметок.
 * При apply=false возвращается сверка (что добавится, что отличается, что совпадает);
 * при apply=true добавляется новое, а отличающееся обновляется только при overwrite=true.
 */
final class Importer {

	public const MAX_NODES        = 1000;
	public const MAX_NOTES        = 500;
	public const MAX_ITEMS        = 2000;
	public const MAX_CARDS        = 200;
	public const MAX_TOTAL_CHARS  = 5000000;
	private const MAX_PREVIEW     = 120;

	private const STATUS_LABEL = array(
		'deadline'    => 'Дедлайн',
		'in_progress' => 'В работе',
		'queued'      => 'В очереди',
		'paused'      => 'Пауза',
		'none'        => 'Без статуса',
		'done'        => 'Готово',
	);

	private const FLAG_LABEL = array(
		'important' => 'Важное',
		'urgent'    => 'Важное и срочное',
	);

	/**
	 * Сверяет (apply=false) или применяет (apply=true) импорт в узле назначения.
	 *
	 * @param int   $dest_id   Узел назначения: проект, направление, задача или подзадача.
	 * @param mixed $content   Структура: notes, children (checklists игнорируются), у проекта ещё cards.
	 * @param int   $user_id   Автор.
	 * @param bool  $apply     false — только предпросмотр сверки, true — запись в БД.
	 * @param bool  $overwrite true — обновлять существующие отличающиеся элементы (при apply=true).
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function run( int $dest_id, mixed $content, int $user_id, bool $apply = true, bool $overwrite = false ) {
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
		$zeros = array(
			'directions' => 0,
			'tasks'      => 0,
			'notes'      => 0,
			'cards'      => 0,
			'checklists' => 0,
			'items'      => 0,
		);
		$state = array(
			'created'  => $zeros,
			'updated'  => $zeros,
			'add'      => $zeros,
			'change'   => $zeros,
			'same'     => $zeros,
			'add_list' => array(),
			'chg_list' => array(),
			'unlinked' => 0,
			'skipped'  => 0,
			'user'     => $user_id,
			'now'      => Schema::now(),
		);

		if ( ! $apply ) {
			$err = self::reconcile( $wpdb, $plan, $dest, $state, true, false, false, array() );
			if ( is_wp_error( $err ) ) {
				return $err;
			}
			return array(
				'preview'  => true,
				'add'      => array_sum( $state['add'] ),
				'change'   => array_sum( $state['change'] ),
				'same'     => array_sum( $state['same'] ),
				'counts'   => array(
					'add'    => $state['add'],
					'change' => $state['change'],
					'same'   => $state['same'],
				),
				'add_list' => $state['add_list'],
				'chg_list' => $state['chg_list'],
				'skipped'  => $budget['skipped'],
			);
		}

		$result = Db::transaction(
			static function () use ( $wpdb, $plan, $dest, &$state, $overwrite ) {
				$err = self::reconcile( $wpdb, $plan, $dest, $state, true, true, $overwrite, array() );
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
			'updated'  => $state['updated'],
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
			$len  = mb_strlen( $html, 'UTF-8' );
			if ( $len > Sanitizer::MAX ) {
				return self::bad( 'Пост слишком большой.' );
			}
			$budget['chars'] = ( $budget['chars'] ?? 0 ) + $len;
			if ( $budget['chars'] > self::MAX_TOTAL_CHARS ) {
				return self::bad( 'Файл импорта слишком большой.' );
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
			$len  = mb_strlen( $html, 'UTF-8' );
			if ( $len > Sanitizer::MAX ) {
				return self::bad( 'Карточка слишком большая.' );
			}
			$budget['chars'] = ( $budget['chars'] ?? 0 ) + $len;
			if ( $budget['chars'] > self::MAX_TOTAL_CHARS ) {
				return self::bad( 'Файл импорта слишком большой.' );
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
	 * Название: одной строкой, не длиннее предела. Пустое допустимо только у заметок.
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
	 * Ключ сравнения названий/текстов при сверке дублей: без крайних пробелов, схлопнутые пробелы, нижний регистр.
	 *
	 * @param string $value Строка.
	 */
	private static function key( string $value ): string {
		return mb_strtolower( trim( (string) preg_replace( '/\s+/u', ' ', $value ) ), 'UTF-8' );
	}

	/**
	 * Короткий фрагмент текста для предпросмотра отличий.
	 *
	 * @param string $value Текст.
	 */
	private static function excerpt( string $value ): string {
		$clean = trim( (string) preg_replace( '/\s+/u', ' ', $value ) );
		if ( '' === $clean ) {
			return '—';
		}
		return mb_strlen( $clean, 'UTF-8' ) > 90 ? mb_substr( $clean, 0, 90, 'UTF-8' ) . '…' : $clean;
	}

	/**
	 * Человекочитаемое описание метаданных задачи/подзадачи для таблицы сверки.
	 *
	 * @param string  $status Статус.
	 * @param ?string $flag   Метка.
	 * @param bool    $pinned Закреплена ли.
	 */
	private static function node_meta( string $status, ?string $flag, bool $pinned ): string {
		$parts = array( self::STATUS_LABEL[ $status ] ?? 'Без статуса' );
		if ( $flag && 'none' !== $flag && isset( self::FLAG_LABEL[ $flag ] ) ) {
			$parts[] = self::FLAG_LABEL[ $flag ];
		}
		if ( $pinned ) {
			$parts[] = 'закреплено';
		}
		return implode( ', ', $parts );
	}

	/**
	 * Человекочитаемое описание карточки «Информации» для таблицы сверки.
	 *
	 * @param string $type    Слаг тега.
	 * @param string $section Название раздела.
	 * @param string $text    Плоский текст.
	 */
	private static function card_meta( string $type, string $section, string $text ): string {
		$head = array( Card_Tags::word( $type ) );
		if ( '' !== $section ) {
			$head[] = 'раздел «' . $section . '»';
		}
		$body = self::excerpt( $text );
		return implode( ', ', $head ) . ( '—' !== $body ? ': ' . $body : '' );
	}

	/**
	 * Добавляет строку в список предпросмотра (с ограничением MAX_PREVIEW).
	 *
	 * @param array<string,mixed> $state Состояние.
	 * @param string              $list  Ключ: add_list или chg_list.
	 * @param array<string,mixed> $row   Запись.
	 */
	private static function push_preview( array &$state, string $list, array $row ): void {
		if ( count( $state[ $list ] ) < self::MAX_PREVIEW ) {
			$state[ $list ][] = $row;
		}
	}

	/**
	 * Сверяет и при $apply=true записывает заметки, карточки и дочерние узлы под узлом $owner.
	 * При $apply=false и новом родителе $owner['id'] === 0: все вложенные элементы считаются новыми.
	 *
	 * @param \wpdb               $wpdb      База.
	 * @param array<string,mixed> $part      Часть плана.
	 * @param array<string,mixed> $owner     Узел-владелец (id=0 для виртуального нового узла в предпросмотре).
	 * @param array<string,mixed> $state     Счётчики и списки предпросмотра.
	 * @param bool                $dest      Это корень назначения.
	 * @param bool                $apply     Записывать ли в БД.
	 * @param bool                $overwrite Обновлять ли отличающиеся существующие элементы.
	 * @param list<string>        $trail     Путь названий от узла назначения.
	 * @return \WP_Error|null
	 */
	private static function reconcile( \wpdb $wpdb, array $part, array $owner, array &$state, bool $dest, bool $apply, bool $overwrite, array $trail ) {
		$nodes_t  = Schema::table( 'nodes' );
		$notes_t  = Schema::table( 'notes' );
		$owner_id = (int) $owner['id'];
		$path_str = implode( ' → ', $trail );

		if ( $part['notes'] ) {
			$have_titles = array();
			$have_texts  = array();
			if ( $owner_id > 0 ) {
				$existing_notes = (array) $wpdb->get_results(
					$wpdb->prepare( "SELECT id, title, content_text, is_pinned FROM $notes_t WHERE scope = 'task' AND node_id = %d", $owner_id ),
					ARRAY_A
				);
				foreach ( $existing_notes as $en ) {
					$et = self::key( (string) ( $en['title'] ?? '' ) );
					if ( '' !== $et && ! isset( $have_titles[ $et ] ) ) {
						$have_titles[ $et ] = $en;
					} else {
						$ex = self::key( (string) ( $en['content_text'] ?? '' ) );
						if ( '' !== $ex && ! isset( $have_texts[ $ex ] ) ) {
							$have_texts[ $ex ] = $en;
						}
					}
				}
			}
			foreach ( $part['notes'] as $note ) {
				$nt       = self::key( (string) ( $note['title'] ?? '' ) );
				$new_txt  = Sanitizer::to_text( $note['html'] );
				$nx       = self::key( $new_txt );
				$new_pin  = ! empty( $note['pinned'] );
				$existing = null;
				if ( '' !== $nt ) {
					$existing = $have_titles[ $nt ] ?? null;
				} elseif ( '' !== $nx ) {
					$existing = $have_texts[ $nx ] ?? null;
				}

				if ( $existing ) {
					$old_txt = (string) ( $existing['content_text'] ?? '' );
					$old_pin = ! empty( $existing['is_pinned'] );
					if ( self::key( $old_txt ) === $nx && $old_pin === $new_pin ) {
						++$state['same']['notes'];
						++$state['skipped'];
						continue;
					}
					++$state['change']['notes'];
					self::push_preview(
						$state,
						'chg_list',
						array(
							'kind'  => 'note',
							'path'  => $path_str,
							'title' => $note['title'] ? $note['title'] : 'Пост без заголовка',
							'old'   => self::excerpt( $old_txt ) . ( $old_pin ? ' [закреп]' : '' ),
							'new'   => self::excerpt( $new_txt ) . ( $new_pin ? ' [закреп]' : '' ),
						)
					);
					if ( $apply && $overwrite && ! empty( $existing['id'] ) ) {
						Db::ok(
							$wpdb->update(
								$notes_t,
								array(
									'content_html' => $note['html'],
									'content_md'   => Sanitizer::clean_md( $note['md'], Sanitizer::MAX ),
									'content_text' => $new_txt,
									'is_pinned'    => $new_pin ? 1 : 0,
									'updated_at'   => $state['now'],
								),
								array( 'id' => (int) $existing['id'] )
							)
						);
						++$state['updated']['notes'];
					} elseif ( $apply ) {
						++$state['skipped'];
					}
					continue;
				}

				$synthetic = array(
					'id'           => 0,
					'title'        => $note['title'],
					'content_text' => $new_txt,
					'is_pinned'    => $new_pin ? 1 : 0,
				);
				if ( '' !== $nt ) {
					$have_titles[ $nt ] = $synthetic;
				} elseif ( '' !== $nx ) {
					$have_texts[ $nx ] = $synthetic;
				}

				++$state['add']['notes'];
				self::push_preview(
					$state,
					'add_list',
					array(
						'kind'  => 'note',
						'path'  => $path_str,
						'title' => $note['title'] ? $note['title'] : 'Пост без заголовка',
						'value' => self::excerpt( $new_txt ) . ( $new_pin ? ' [закреп]' : '' ),
					)
				);
				if ( $apply ) {
					Notes::insert( $owner, $note['title'], $note['html'], $note['md'], $state['user'], $new_pin, array(), $owner['depth'] > 0 );
					++$state['created']['notes'];
				}
			}
		}

		if ( $dest && $part['cards'] ) {
			$existing_cards = $owner_id > 0 ? (array) $wpdb->get_results(
				$wpdb->prepare( "SELECT id, title, card_type, content_text, section_id FROM $notes_t WHERE scope = 'wall' AND project_id = %d", $owner_id ),
				ARRAY_A
			) : array();
			$sec_names      = array();
			if ( $owner_id > 0 ) {
				foreach ( Sections::all( $owner_id ) as $sec ) {
					$sec_names[ (int) $sec['id'] ] = (string) $sec['name'];
				}
			}
			$have_cards = array();
			foreach ( $existing_cards as $ec ) {
				$ck = self::key( (string) ( $ec['title'] ?? '' ) );
				if ( '' !== $ck && ! isset( $have_cards[ $ck ] ) ) {
					$have_cards[ $ck ] = $ec;
				}
			}
			$new_cards = array();
			$upd_cards = array();
			foreach ( $part['cards'] as $card ) {
				$ck      = self::key( (string) $card['title'] );
				$new_txt = Sanitizer::to_text( $card['html'] );
				if ( isset( $have_cards[ $ck ] ) ) {
					$ec          = $have_cards[ $ck ];
					$old_type    = (string) ( $ec['card_type'] ?? 'data' );
					$old_txt     = (string) ( $ec['content_text'] ?? '' );
					$old_sec     = $sec_names[ (int) ( $ec['section_id'] ?? 0 ) ] ?? '';
					$same_sec    = '' === $card['section'] || Sections::key( $old_sec ) === Sections::key( $card['section'] );
					if ( $old_type === $card['type'] && self::key( $old_txt ) === self::key( $new_txt ) && $same_sec ) {
						++$state['same']['cards'];
						++$state['skipped'];
						continue;
					}
					++$state['change']['cards'];
					self::push_preview(
						$state,
						'chg_list',
						array(
							'kind'  => 'card',
							'path'  => 'Информация',
							'title' => $card['title'],
							'old'   => self::card_meta( $old_type, $old_sec, $old_txt ),
							'new'   => self::card_meta( $card['type'], '' !== $card['section'] ? $card['section'] : $old_sec, $new_txt ),
						)
					);
					if ( $apply && $overwrite && ! empty( $ec['id'] ) ) {
						$upd_cards[] = array(
							'existing' => $ec,
							'card'     => $card,
							'text'     => $new_txt,
						);
					} elseif ( $apply ) {
						++$state['skipped'];
					}
					continue;
				}
				$have_cards[ $ck ] = array(
					'id'           => 0,
					'title'        => $card['title'],
					'card_type'    => $card['type'],
					'content_text' => $new_txt,
					'section_id'   => 0,
				);
				$new_cards[]       = $card;
				++$state['add']['cards'];
				self::push_preview(
					$state,
					'add_list',
					array(
						'kind'  => 'card',
						'path'  => 'Информация',
						'title' => $card['title'],
						'value' => self::card_meta( $card['type'], $card['section'], $new_txt ),
					)
				);
			}
			if ( $new_cards && count( $existing_cards ) + count( $new_cards ) > Wall::MAX_CARDS ) {
				return Db::conflict( 'office_too_many', sprintf( 'На стене не больше %d карточек.', Wall::MAX_CARDS ) );
			}
			if ( $apply && ( $new_cards || $upd_cards ) ) {
				$all_sec_names = array();
				foreach ( $new_cards as $c ) {
					if ( '' !== $c['section'] ) {
						$all_sec_names[] = $c['section'];
					}
				}
				foreach ( $upd_cards as $u ) {
					if ( '' !== $u['card']['section'] ) {
						$all_sec_names[] = $u['card']['section'];
					}
				}
				$sec_map = $all_sec_names ? Sections::ensure_names( $owner_id, $all_sec_names ) : array();
				foreach ( $upd_cards as $u ) {
					$c      = $u['card'];
					$sec_id = '' !== $c['section']
						? ( $sec_map[ Sections::key( $c['section'] ) ] ?? 0 )
						: (int) ( $u['existing']['section_id'] ?? 0 );
					Db::ok(
						$wpdb->update(
							$notes_t,
							array(
								'card_type'    => $c['type'],
								'content_html' => $c['html'],
								'content_md'   => Sanitizer::clean_md( $c['md'], Sanitizer::MAX ),
								'content_text' => $u['text'],
								'section_id'   => $sec_id,
								'updated_at'   => $state['now'],
							),
							array( 'id' => (int) $u['existing']['id'] )
						)
					);
					++$state['updated']['cards'];
				}
				if ( $new_cards ) {
					$pos = Wall::tail( 'wall', $owner_id );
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
		}

		if ( $part['children'] ) {
			$have_children = array();
			if ( $owner_id > 0 ) {
				$existing_nodes = (array) $wpdb->get_results(
					$wpdb->prepare( "SELECT id, title, status, flag, is_pinned FROM $nodes_t WHERE parent_id = %d AND is_archived = 0", $owner_id ),
					ARRAY_A
				);
				foreach ( $existing_nodes as $en ) {
					$ek = self::key( (string) $en['title'] );
					if ( '' !== $ek && ! isset( $have_children[ $ek ] ) ) {
						$have_children[ $ek ] = $en;
					}
				}
			}
			$position = ( $apply && $owner_id > 0 )
				? (int) $wpdb->get_var( $wpdb->prepare( "SELECT COALESCE(MAX(position), 0) FROM $nodes_t WHERE parent_id = %d", $owner_id ) )
				: 0;

			foreach ( $part['children'] as $child ) {
				$depth       = (int) $owner['depth'] + 1;
				$ck          = self::key( (string) $child['title'] );
				$kind        = 1 === $depth ? 'direction' : ( 2 === $depth ? 'task' : 'subtask' );
				$bucket_key  = 1 === $depth ? 'directions' : 'tasks';
				$child_trail = array_merge( $trail, array( (string) $child['title'] ) );

				if ( isset( $have_children[ $ck ] ) ) {
					$existing  = $have_children[ $ck ];
					$target_id = (int) $existing['id'];
					if ( 1 === $depth ) {
						++$state['same']['directions'];
						++$state['skipped'];
					} else {
						$old_status = (string) ( $existing['status'] ? $existing['status'] : 'none' );
						$old_flag   = (string) ( $existing['flag'] ? $existing['flag'] : 'none' );
						$old_pin    = ! empty( $existing['is_pinned'] );
						$new_status = (string) $child['status'];
						$new_flag   = (string) $child['flag'];
						$new_pin    = ! empty( $child['pinned'] );

						if ( $old_status === $new_status && $old_flag === $new_flag && $old_pin === $new_pin ) {
							++$state['same']['tasks'];
							++$state['skipped'];
						} else {
							++$state['change']['tasks'];
							self::push_preview(
								$state,
								'chg_list',
								array(
									'kind'  => $kind,
									'path'  => $path_str,
									'title' => $child['title'],
									'old'   => self::node_meta( $old_status, $old_flag, $old_pin ),
									'new'   => self::node_meta( $new_status, $new_flag, $new_pin ),
								)
							);
							if ( $apply && $overwrite && $target_id > 0 ) {
								$upd = array(
									'status'     => $new_status,
									'flag'       => 'none' === $new_flag ? null : $new_flag,
									'is_pinned'  => $new_pin ? 1 : 0,
									'updated_at' => $state['now'],
								);
								if ( 2 === $depth && $old_status !== $new_status ) {
									$upd['board_position'] = Nodes::board_tail( (int) $owner['project_id'], $new_status );
								}
								Db::ok( $wpdb->update( $nodes_t, $upd, array( 'id' => $target_id ) ) );
								++$state['updated']['tasks'];
							} elseif ( $apply ) {
								++$state['skipped'];
							}
						}
					}
				} else {
					++$state['add'][ $bucket_key ];
					self::push_preview(
						$state,
						'add_list',
						array(
							'kind'  => $kind,
							'path'  => $path_str,
							'title' => $child['title'],
							'value' => $depth >= 2
								? self::node_meta( (string) $child['status'], (string) $child['flag'], ! empty( $child['pinned'] ) )
								: 'направление',
						)
					);
					if ( $apply ) {
						$row = array(
							'project_id'  => $owner['project_id'],
							'parent_id'   => $owner_id,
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
						$target_id = (int) $wpdb->insert_id;
						++$state['created'][ $bucket_key ];
					} else {
						$target_id = 0;
					}
					$have_children[ $ck ] = array(
						'id'        => $target_id,
						'title'     => $child['title'],
						'status'    => $child['status'],
						'flag'      => $child['flag'],
						'is_pinned' => ! empty( $child['pinned'] ) ? 1 : 0,
					);
				}

				$err = self::reconcile(
					$wpdb,
					$child,
					array(
						'id'         => $target_id,
						'project_id' => $owner['project_id'],
						'depth'      => $depth,
					),
					$state,
					false,
					$apply,
					$overwrite,
					$child_trail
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
