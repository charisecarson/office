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
	public const MODES   = array( 'structure', 'full' );

	private const STATUS = array(
		'in_progress' => 'В работе',
		'paused'      => 'Пауза',
		'done'        => 'Готово',
	);
	private const FLAG   = array(
		'important' => 'важное',
		'urgent'    => 'срочное',
	);
	private const KIND   = array(
		'common'  => 'общий',
		'private' => 'частный',
		'extra'   => 'дополнительный',
	);

	private const KEYWORD_HEADING = '/^#{1,6}[ \t]+(?:(?:Проект|Направление|Задача|Чек-лист|Заметка|Пост|Карточка|Промт|Промпт):|Сводная|Информация[ \t]*$)/iu';

	/**
	 * Markdown ветки.
	 *
	 * @param array<string,mixed> $node Корень выгрузки.
	 * @param string              $mode structure или full.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function build( array $node, string $mode ) {
		if ( ! in_array( $mode, self::MODES, true ) ) {
			return Db::bad( 'office_bad_mode', 'Режим: structure или full.' );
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
			'lists'    => Checklists::for_project( $node['project_id'] ),
			'notes'    => $full ? Notes::for_project( $node['project_id'] ) : array(),
			'prompts'  => $full ? Prompts::for_project( $node['project_id'] ) : array(),
			'full'     => $full,
			'blocks'   => array(),
			'counts'   => array(
				'nodes'      => 0,
				'notes'      => 0,
				'checklists' => 0,
				'items'      => 0,
				'cards'      => 0,
				'prompts'    => 0,
			),
			'warnings' => array(),
		);
		self::emit( $ctx, $map[ $node['id'] ] );
		if ( $full && 0 === $node['depth'] ) {
			self::emit_wall( $ctx, Wall::rows( $node['id'] ) );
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
	 * Сводная проекта в конце выгрузки: `## Информация` и карточки `### Карточка: Заголовок [тип]` (ТЗ, 8.2).
	 * Раздел пишется, только если на стене есть карточки.
	 *
	 * @param array<string,mixed>       $ctx   Состояние выгрузки.
	 * @param list<array<string,mixed>> $cards Карточки стены в порядке стены.
	 */
	private static function emit_wall( array &$ctx, array $cards ): void {
		if ( ! $cards ) {
			return;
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

			$ctx['blocks'][] = '### Карточка: ' . self::esc_title( (string) $card['title'] ) . ' [' . $type . ']' . ( '' === trim( $md ) ? '' : "\n" . $md );
			++$ctx['counts']['cards'];
		}
	}

	/**
	 * Выводит узел и всё внутри него: сначала чек-листы, заметки и промты доски, затем дочерние узлы.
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
			if ( isset( self::STATUS[ (string) $row['status'] ] ) ) {
				$head .= ' [' . self::STATUS[ $row['status'] ] . ']';
			}
			if ( isset( self::FLAG[ (string) $row['flag'] ] ) ) {
				$head .= ' [' . self::FLAG[ $row['flag'] ] . ']';
			}
			if ( ! empty( $row['is_pinned'] ) ) {
				$head .= ' [закреплено]';
			}
		}
		$ctx['blocks'][] = $head;
		++$ctx['counts']['nodes'];

		$notes = $ctx['full'] ? ( $ctx['notes'][ $row['id'] ] ?? array() ) : array();
		$leaf  = self::hashes( $level + 1 );

		$titles = array();
		foreach ( $notes as $note ) {
			if ( null !== $note['title'] ) {
				$titles[ $note['id'] ] = $note['title'];
			}
		}

		// Чек-листы бывают у проекта, задачи и подзадачи; привязка пункта проекта к задаче в обмен не входит, остаётся текст.
		if ( 1 !== $depth ) {
			foreach ( $ctx['lists'][ $row['id'] ] ?? array() as $list ) {
				$lines = array();
				foreach ( $list['items'] as $item ) {
					$text = self::esc_item( $item['text'] );
					if ( $ctx['full'] && $item['note_id'] && isset( $titles[ $item['note_id'] ] ) ) {
						$text .= ' → пост «' . $titles[ $item['note_id'] ] . '»';
					}
					$lines[] = '- [' . ( $item['done'] ? 'x' : ' ' ) . '] ' . $text;
					++$ctx['counts']['items'];
				}
				$name            = Checklists::DEFAULT === $list['title'] ? '' : ' ' . self::esc_title( $list['title'] );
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
			$name            = null === $note['title'] ? '' : ' ' . self::esc_title( $note['title'] );
			$pin             = $note['is_pinned'] && $depth >= 2 ? ' [закреп]' : '';
			$ctx['blocks'][] = $leaf . ' Пост:' . $name . $pin . "\n" . $md;
			++$ctx['counts']['notes'];
		}

		// Доска промтов: вид пишется всегда, отметки — только поставленные; ссылка на чат и заметка в обмен не входят.
		foreach ( $depth >= 2 && $row['has_board'] ? ( $ctx['prompts'][ $row['id'] ] ?? array() ) : array() as $prompt ) {
			$head = $leaf . ' Промт: ' . self::esc_title( $prompt['title'] ) . ' [' . self::KIND[ $prompt['kind'] ] . ']';
			if ( $prompt['used'] ) {
				$head .= ' [запущен]';
			}
			if ( $prompt['improved'] ) {
				$head .= ' [улучшен]';
			}
			$text            = self::guard( $prompt['text'] );
			$ctx['blocks'][] = $head . ( '' === trim( $text ) ? '' : "\n" . $text );
			++$ctx['counts']['prompts'];
		}

		foreach ( $ctx['children'][ $row['id'] ] ?? array() as $child ) {
			self::emit( $ctx, $child );
		}
	}
}
