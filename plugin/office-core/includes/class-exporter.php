<?php
/**
 * Экспорт ветки дерева в Markdown (ТЗ, раздел 8).
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

/**
 * Собирает текст из дерева и сохранённого content_md; архивное не попадает.
 */
final class Exporter {

	public const VERSION = 1;
	/**
	 * Режимы: content — направления с задачами, посты и заметки, без статусов, меток и чек-листов; full — все данные ветки:
	 * ещё статусы, метки, чек-листы и (у проекта) карточки «Информации». Данные страниц-инструментов (Путь к цели, Стена) не входят ни в один.
	 */
	public const MODES = array( 'content', 'full' );

	private const STATUS = array(
		'queued'      => 'В очереди',
		'in_progress' => 'В работе',
		'deadline'    => 'Дедлайн',
		'paused'      => 'Пауза',
		'done'        => 'Готово',
	);
	private const FLAG   = array(
		'important' => 'важное',
		'urgent'    => 'срочное',
	);
	private const KEYWORD_HEADING = '/^#{1,6}[ \t]+(?:(?:Проект|Направление|Задача|Чек-лист|Заметка|Пост|Карточка|Промт|Промпт):|Сводная|Информация[ \t]*$)/iu';

	/**
	 * Markdown ветки.
	 *
	 * @param array<string,mixed> $node Корень выгрузки.
	 * @param string              $mode content или full.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function build( array $node, string $mode ) {
		if ( ! in_array( $mode, self::MODES, true ) ) {
			return Db::bad( 'office_bad_mode', 'Режим: content или full.' );
		}
		$map = Nodes::project_rows( $node['project_id'] );
		if ( ! isset( $map[ $node['id'] ] ) ) {
			return Rest\Base::not_found( 'Не найдено. Обнови страницу.' );
		}
		if ( Nodes::is_hidden( $node, $map ) ) {
			return Db::conflict( 'office_archived', 'Это в архиве. Сначала верни.' );
		}

		$full     = 'full' === $mode;
		$children = array();
		foreach ( $map as $row ) {
			if ( ! $row['is_archived'] && null !== $row['parent_id'] ) {
				$children[ $row['parent_id'] ][] = $row;
			}
		}
		foreach ( $children as &$list ) {
			usort( $list, static fn( $a, $b ) => array( $a['position'], $a['id'] ) <=> array( $b['position'], $b['id'] ) );
		}
		unset( $list );

		$ctx = array(
			'map'      => $map,
			'children' => $children,
			'lists'    => $full ? Checklists::export_map( $node['project_id'] ) : array(),
			'notes'    => Notes::for_project( $node['project_id'] ),
			'full'     => $full,
			'blocks'   => array(),
			'counts'   => array(
				'nodes'      => 0,
				'notes'      => 0,
				'checklists' => 0,
				'items'      => 0,
				'cards'      => 0,
			),
			'warnings' => array(),
			'lossy'    => array(
				'notes' => 0,
				'cards' => 0,
			),
		);
		self::emit( $ctx, $map[ $node['id'] ] );
		if ( $full && 0 === $node['depth'] ) {
			self::emit_wall( $ctx, Wall::rows( $node['id'] ), (int) $node['id'] );
		}
		$lossy = self::lossy_warning( $ctx['lossy'] );
		if ( null !== $lossy ) {
			array_unshift( $ctx['warnings'], $lossy );
		}

		$text = '<!-- office-export v' . self::VERSION . " -->\n" . implode( "\n\n", $ctx['blocks'] ) . "\n";
		return array(
			'mode'     => $mode,
			'markdown' => $text,
			'counts'   => $ctx['counts'],
			'lines'    => substr_count( $text, "\n" ),
			'warnings' => $ctx['warnings'],
		);
	}

	/**
	 * Есть ли в очищенном HTML таблица, которая в Markdown упрощается: объединённые ячейки (colspan, rowspan), цвет фона, несколько
	 * абзацев или список в ячейке. Таблица Markdown хранит одну строку текста в ячейке и не знает ни объединения, ни цвета.
	 *
	 * @param string $html Очищенный HTML заметки или карточки.
	 */
	public static function has_lossy_table( string $html ): bool {
		if ( false === stripos( $html, '<table' ) ) {
			return false;
		}
		if ( preg_match( '~<t[dh]\b[^>]{0,300}\s(?:colspan|rowspan|data-bg)=~i', $html ) ) {
			return true;
		}
		$parts = preg_split( '~(</?t[dh]\b[^>]*>|<p\b|<ul\b|<ol\b)~i', $html, -1, PREG_SPLIT_DELIM_CAPTURE | PREG_SPLIT_NO_EMPTY );
		$in    = false;
		$paras = 0;
		foreach ( is_array( $parts ) ? $parts : array() as $part ) {
			if ( '<' !== $part[0] ) {
				continue;
			}
			$tag = strtolower( substr( $part, 0, 4 ) );
			if ( '<td' === substr( $tag, 0, 3 ) || '<th' === substr( $tag, 0, 3 ) ) {
				$in    = true;
				$paras = 0;
			} elseif ( '</td' === $tag || '</th' === $tag ) {
				$in = false;
			} elseif ( $in && '<p' === substr( $tag, 0, 2 ) ) {
				if ( ++$paras > 1 ) {
					return true;
				}
			} elseif ( $in ) {
				return true;
			}
		}
		return false;
	}

	/**
	 * Предупреждение о таблицах, которые Markdown упрощает; null, если таких нет.
	 *
	 * @param array{notes:int,cards:int} $lossy Сколько постов и карточек с такими таблицами попало в выгрузку.
	 */
	private static function lossy_warning( array $lossy ): ?string {
		if ( ! $lossy['notes'] && ! $lossy['cards'] ) {
			return null;
		}
		$where = array();
		if ( $lossy['notes'] ) {
			$where[] = $lossy['notes'] . ' ' . self::plural( $lossy['notes'], 'пост', 'поста', 'постов' );
		}
		if ( $lossy['cards'] ) {
			$where[] = $lossy['cards'] . ' ' . self::plural( $lossy['cards'], 'карточка', 'карточки', 'карточек' );
		}
		return 'Таблицы с объединением и цветом в Markdown упрощаются: объединение ячеек и цвет теряются, абзацы и списки в ячейке сливаются в одну строку (' . implode( ', ', $where ) . ').';
	}

	/**
	 * Склонение по числу.
	 *
	 * @param int    $n   Число.
	 * @param string $one 1 пост.
	 * @param string $few 2–4 поста.
	 * @param string $many 5 постов.
	 */
	private static function plural( int $n, string $one, string $few, string $many ): string {
		$m100 = $n % 100;
		$m10  = $n % 10;
		if ( $m100 >= 11 && $m100 <= 14 ) {
			return $many;
		}
		return 1 === $m10 ? $one : ( $m10 >= 2 && $m10 <= 4 ? $few : $many );
	}

	/**
	 * Экранирует в тексте заметки заголовки с ключевыми словами формата, обратной косой чертой (ТЗ, 8.4, п. 8),
	 * и закрывает незакрытый ограждённый блок, чтобы он не поглотил остальной текст.
	 *
	 * @param string $md Markdown заметки.
	 */
	public static function guard( string $md ): string {
		$lines = explode( "\n", trim( str_replace( array( "\r\n", "\r" ), "\n", $md ) ) );
		$fence = null;
		foreach ( $lines as $i => $raw ) {
			if ( preg_match( '/^ {0,3}(`{3,}|~{3,})(.*)$/u', $raw, $m ) ) {
				if ( null === $fence ) {
					$fence = $m[1];
				} elseif ( $m[1][0] === $fence[0] && strlen( $m[1] ) >= strlen( $fence ) && '' === trim( $m[2] ) ) {
					$fence = null;
				}
				continue;
			}
			if ( null === $fence && preg_match( self::KEYWORD_HEADING, $raw ) ) {
				$lines[ $i ] = '\\' . $raw;
			}
		}
		if ( null !== $fence ) {
			$lines[] = $fence;
		}
		return implode( "\n", $lines );
	}

	/**
	 * Экранирование названия: обратная косая и квадратные скобки, чтобы название не читалось как статус.
	 *
	 * @param string $title Название.
	 */
	private static function esc_title( string $title ): string {
		return (string) preg_replace( '/[\\\\\[\]]/', '\\\\$0', $title );
	}

	/**
	 * Экранирование текста пункта: обратная косая и стрелка перед словом «заметка».
	 *
	 * @param string $text Текст пункта.
	 */
	private static function esc_item( string $text ): string {
		$text = str_replace( '\\', '\\\\', $text );
		return (string) preg_replace( '/→(?=[ \t]*(?:заметка|пост))/u', '\\\\→', $text );
	}

	/**
	 * Уровень заголовка: не глубже шестого.
	 *
	 * @param int $level Желаемый уровень.
	 */
	private static function hashes( int $level ): string {
		return str_repeat( '#', min( 6, max( 1, $level ) ) );
	}

	/**
	 * Название узла; ниже шестого уровня — путь от предка шестого уровня (ТЗ, 8.4, п. 7).
	 *
	 * @param array<string,mixed>            $row Узел.
	 * @param array<int,array<string,mixed>> $map Узлы проекта.
	 */
	private static function node_title( array $row, array $map ): string {
		if ( $row['depth'] < 6 ) {
			return $row['title'];
		}
		$path = array( $row['title'] );
		$cur  = $row;
		while ( $cur['depth'] > 5 && isset( $map[ $cur['parent_id'] ] ) ) {
			$cur = $map[ $cur['parent_id'] ];
			array_unshift( $path, $cur['title'] );
		}
		return implode( ' / ', $path );
	}

	/**
	 * Сводная проекта в конце выгрузки: `## Информация` и карточки `### Карточка: Заголовок [тип]` (с `[раздел: Название]`, если задан; ТЗ, 8.2).
	 * Раздел пишется, только если на стене есть карточки.
	 *
	 * @param array<string,mixed>       $ctx        Состояние выгрузки.
	 * @param list<array<string,mixed>> $cards      Карточки стены в порядке стены.
	 * @param int                       $project_id Проект.
	 */
	private static function emit_wall( array &$ctx, array $cards, int $project_id ): void {
		if ( ! $cards ) {
			return;
		}
		$sections = array();
		foreach ( Sections::all( $project_id ) as $sec ) {
			$sections[ $sec['id'] ] = $sec['name'];
		}
		$ctx['blocks'][] = '## Информация';
		foreach ( $cards as $card ) {
			$md = trim( $card['content_md'] );
			if ( '' === $md ) {
				$md = $card['content_text'];
				if ( '' !== trim( $md ) ) {
					$ctx['warnings'][] = 'У карточки «' . $card['title'] . '» нет Markdown: выгружен чистый текст.';
				}
			}
			$md   = self::guard( $md );
			$type = Card_Tags::word( (string) $card['card_type'] );
			if ( '' !== trim( $md ) && self::has_lossy_table( (string) $card['content_html'] ) ) {
				++$ctx['lossy']['cards'];
			}

			$sec_id  = (int) ( $card['section_id'] ?? 0 );
			$sec_tag = $sec_id && isset( $sections[ $sec_id ] ) ? ' [раздел: ' . self::esc_title( $sections[ $sec_id ] ) . ']' : '';
			$ctx['blocks'][] = '### Карточка: ' . self::esc_title( (string) $card['title'] ) . ' [' . $type . ']' . $sec_tag . ( '' === trim( $md ) ? '' : "\n" . $md );
			++$ctx['counts']['cards'];
		}
	}

	/**
	 * Выводит узел и всё внутри него: сначала чек-листы и заметки, затем дочерние узлы.
	 *
	 * @param array<string,mixed> $ctx Состояние выгрузки.
	 * @param array<string,mixed> $row Узел.
	 */
	private static function emit( array &$ctx, array $row ): void {
		$depth = $row['depth'];
		$level = min( 6, $depth + 1 );
		$word  = match ( true ) {
			0 === $depth => 'Проект',
			1 === $depth => 'Направление',
			default      => 'Задача',
		};
		$head = self::hashes( $level ) . ' ' . $word . ': ' . self::esc_title( self::node_title( $row, $ctx['map'] ) );
		if ( $depth >= 2 ) {
			if ( $ctx['full'] && isset( self::STATUS[ (string) $row['status'] ] ) ) {
				$head .= ' [' . self::STATUS[ $row['status'] ] . ']';
			}
			if ( $ctx['full'] && isset( self::FLAG[ (string) $row['flag'] ] ) ) {
				$head .= ' [' . self::FLAG[ $row['flag'] ] . ']';
			}
			if ( ! empty( $row['is_pinned'] ) ) {
				$head .= ' [закреплено]';
			}
		}
		$ctx['blocks'][] = $head;
		++$ctx['counts']['nodes'];

		$notes = $ctx['notes'][ $row['id'] ] ?? array();
		$leaf  = self::hashes( $level + 1 );

		// Свободные разделы идут под проектом, раздел задачи под задачей; привязка пункта к задаче в обмен не входит, остаётся текст.
		if ( 1 !== $depth ) {
			foreach ( $ctx['lists'][ $row['id'] ] ?? array() as $list ) {
				$lines = array();
				foreach ( $list['items'] as $item ) {
					$lines[] = '- [' . ( $item['done'] ? 'x' : ' ' ) . '] ' . self::esc_item( $item['text'] );
					++$ctx['counts']['items'];
				}
				// Раздел задачи называется как задача и стоит под ней: название не пишется.
				$name            = null !== $list['task_id'] || Checklists::DEFAULT === $list['title'] ? '' : ' ' . self::esc_title( $list['title'] );
				$ctx['blocks'][] = $leaf . ' Чек-лист:' . $name . ( $lines ? "\n" . implode( "\n", $lines ) : '' );
				++$ctx['counts']['checklists'];
			}
		}

		foreach ( $notes as $note ) {
			$md = trim( $note['content_md'] );
			if ( '' === $md ) {
				$md = $note['content_text'];
				if ( '' !== trim( $md ) ) {
					$ctx['warnings'][] = 'У поста' . ( $note['title'] ? ' «' . $note['title'] . '»' : '' ) . ' нет Markdown: выгружен чистый текст.';
				}
			}
			$md = self::guard( $md );
			if ( '' === trim( $md ) ) {
				continue;
			}
			if ( self::has_lossy_table( (string) $note['content_html'] ) ) {
				++$ctx['lossy']['notes'];
			}
			$name            = null === $note['title'] ? '' : ' ' . self::esc_title( $note['title'] );
			$pin             = $note['is_pinned'] && $depth >= 2 ? ' [закреп]' : '';
			$ctx['blocks'][] = $leaf . ' Пост:' . $name . $pin . "\n" . $md;
			++$ctx['counts']['notes'];
		}

		foreach ( $ctx['children'][ $row['id'] ] ?? array() as $child ) {
			self::emit( $ctx, $child );
		}
	}
}
