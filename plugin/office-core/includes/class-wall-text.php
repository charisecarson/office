<?php
/**
 * Длинный текст страницы «Стена» в Markdown и обратно (выгрузка и импорт).
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

/**
 * Поддерживается ровно то, что хранит длинный текст «Стены» (профиль wall в Sanitizer): абзацы, перенос строки, **жирный**, *курсив*,
 * ~~зачёркнутый~~, ==маркер==, `код`, [ссылка](адрес), списки «- », «1. », «- [ ] » до трёх уровней (отступ два пробела) и блок промта
 * в ограде из обратных кавычек: ```промт Название … ```. Знаки разметки в обычном тексте экранируются обратной чертой.
 * Разбор линейный: один проход по строке, без регулярных выражений над текстом пользователя; результат импорта всё равно проходит
 * Sanitizer::clean при записи карточки, так что опасная разметка не сохранится, даже если разбор ошибётся.
 */
final class Wall_Text {

	/**
	 * Глубина вложенных списков.
	 */
	public const DEPTH = 3;

	/**
	 * Знаки, перед которыми обратная черта означает «этот знак буквально».
	 */
	private const ESCAPABLE = '\\*~=`[]-+.0123456789#>|';

	/**
	 * Знаки, которые в обычном тексте экранируются всегда.
	 */
	private const ALWAYS = '\\*~=`[]';

	/**
	 * HTML длинного текста (после Sanitizer) → Markdown.
	 *
	 * @param string $html HTML.
	 * @return string Строки через «\n», без хвостового перевода строки.
	 */
	public static function to_markdown( string $html ): string {
		$blocks  = array();
		$cur     = '';
		$lists   = array();
		$lines   = array();
		$item    = null;
		$prompt  = null;
		$link    = array();
		$head    = 0;
		$tbl     = null;
		$pos     = 0;
		$len     = strlen( $html );
		$flush_p = static function () use ( &$cur, &$blocks ): void {
			$text = self::lines_of( $cur, false );
			if ( '' !== trim( $text ) ) {
				$blocks[] = $text;
			}
			$cur = '';
		};
		$flush_i = static function () use ( &$cur, &$lines, &$item ): void {
			if ( null === $item ) {
				return;
			}
			$text = self::lines_of( $cur, true, str_repeat( '  ', $item['depth'] ) . '  ' );
			$lines[] = str_repeat( '  ', $item['depth'] ) . $item['mark'] . $text;
			$item    = null;
			$cur     = '';
		};
		while ( $pos < $len ) {
			$lt = strpos( $html, '<', $pos );
			if ( false === $lt ) {
				$lt = $len;
			}
			if ( $lt > $pos ) {
				$text = html_entity_decode( substr( $html, $pos, $lt - $pos ), ENT_QUOTES | ENT_HTML5, 'UTF-8' );
				if ( null !== $prompt ) {
					$prompt['text'] .= $text;
				} else {
					$cur .= self::esc( str_replace( array( "\r", "\n" ), ' ', $text ) );
				}
				$pos = $lt;
				continue;
			}
			$gt = strpos( $html, '>', $pos );
			if ( false === $gt ) {
				$cur .= self::esc( html_entity_decode( substr( $html, $pos ), ENT_QUOTES | ENT_HTML5, 'UTF-8' ) );
				break;
			}
			$tag = substr( $html, $pos + 1, $gt - $pos - 1 );
			$pos = $gt + 1;
			$end = '/' === ( $tag[0] ?? '' );
			$tag = $end ? substr( $tag, 1 ) : $tag;
			$sp  = strcspn( $tag, " \t\n/" );
			$nm  = strtolower( substr( $tag, 0, $sp ) );
			$att = substr( $tag, $sp );
			if ( null !== $prompt ) {
				if ( $end && 'div' === $nm ) {
					$blocks[] = self::fence( $prompt['title'], $prompt['text'] );
					$prompt   = null;
				}
				continue;
			}
			if ( null !== $tbl && in_array( $nm, array( 'ul', 'ol', 'li', 'div', 'pre' ), true ) ) {
				// Внутри ячейки списки и блоки разворачиваются в текст: в таблице Markdown ячейка — одна строка.
				$cur .= $end || 'li' === $nm ? ' ' : '';
				continue;
			}
			switch ( $nm ) {
				case 'h2':
				case 'h3':
				case 'h4':
					if ( $end ) {
						$text = trim( (string) preg_replace( '/\s+/u', ' ', $cur ) );
						if ( $head > 0 && '' !== $text ) {
							$blocks[] = str_repeat( '#', $head ) . ' ' . $text;
						}
						$cur  = '';
						$head = 0;
					} else {
						$flush_i();
						$flush_p();
						$head = (int) substr( $nm, 1 );
					}
					break;
				case 'table':
					if ( $end ) {
						if ( null !== $tbl ) {
							$md = self::table_markdown( $tbl );
							if ( '' !== $md ) {
								$blocks[] = $md;
							}
						}
						$tbl = null;
					} else {
						$flush_i();
						$flush_p();
						$tbl = array(
							'rows'  => array(),
							'row'   => array(),
							'align' => array(),
							'cell_align' => '',
						);
					}
					break;
				case 'tr':
					if ( null !== $tbl ) {
						if ( $end && $tbl['row'] ) {
							$tbl['rows'][] = $tbl['row'];
						}
						$tbl['row'] = array();
					}
					break;
				case 'th':
				case 'td':
					if ( null !== $tbl ) {
						if ( $end ) {
							$cell = trim( (string) preg_replace( '/\s+/u', ' ', $cur ) );
							if ( ! $tbl['rows'] ) {
								$tbl['align'][ count( $tbl['row'] ) ] = $tbl['cell_align'];
							}
							$tbl['row'][] = str_replace( '|', '\\|', $cell );
						} else {
							$tbl['cell_align'] = self::attr( $att, 'data-align' );
						}
						$cur = '';
					}
					break;
				case 'p':
					if ( null !== $tbl ) {
						$cur .= $end ? ' ' : '';
					} elseif ( $end ) {
						if ( null === $item ) {
							$flush_p();
						}
					} elseif ( null !== $item && '' !== $cur ) {
						$cur .= "\n";
					}
					break;
				case 'br':
					$cur .= "\n";
					break;
				case 'ul':
				case 'ol':
					if ( $end ) {
						$flush_i();
						array_pop( $lists );
						if ( ! $lists && $lines ) {
							$blocks[] = implode( "\n", $lines );
							$lines    = array();
						}
					} else {
						$flush_i();
						if ( ! $lists ) {
							$flush_p();
						}
						$lists[] = array(
							'n'    => 0,
							'task' => 'taskList' === self::attr( $att, 'data-type' ),
							'ol'   => 'ol' === $nm,
						);
					}
					break;
				case 'li':
					if ( $end ) {
						$flush_i();
					} elseif ( $lists ) {
						$flush_i();
						$top  = count( $lists ) - 1;
						$list = &$lists[ $top ];
						++$list['n'];
						if ( $list['task'] ) {
							$mark = 'true' === self::attr( $att, 'data-checked' ) ? '- [x] ' : '- [ ] ';
						} else {
							$mark = $list['ol'] ? $list['n'] . '. ' : '- ';
						}
						unset( $list );
						$item = array(
							'depth' => min( $top, self::DEPTH - 1 ),
							'mark'  => $mark,
						);
						$cur  = '';
					}
					break;
				case 'div':
					if ( ! $end && 'prompt' === self::attr( $att, 'data-type' ) ) {
						$flush_i();
						$flush_p();
						$prompt = array(
							'title' => html_entity_decode( self::attr( $att, 'data-title' ), ENT_QUOTES | ENT_HTML5, 'UTF-8' ),
							'text'  => '',
						);
					}
					break;
				case 'strong':
					$cur .= '**';
					break;
				case 'em':
					$cur .= '*';
					break;
				case 's':
					$cur .= '~~';
					break;
				case 'mark':
					$cur .= '==';
					break;
				case 'code':
					$cur .= '`';
					break;
				case 'a':
					if ( $end ) {
						$href = array_pop( $link );
						$cur .= null === $href ? '' : '](' . self::url_out( $href ) . ')';
					} else {
						$href   = html_entity_decode( self::attr( $att, 'href' ), ENT_QUOTES | ENT_HTML5, 'UTF-8' );
						$link[] = '' === $href ? null : $href;
						$cur   .= '' === $href ? '' : '[';
					}
					break;
			}
		}
		$flush_i();
		if ( $lines ) {
			$blocks[] = implode( "\n", $lines );
		}
		if ( null !== $prompt ) {
			$blocks[] = self::fence( $prompt['title'], $prompt['text'] );
		}
		$flush_p();
		return implode( "\n\n", $blocks );
	}

	/**
	 * Таблица (строки ячеек, выравнивание по столбцам) → таблица Markdown: первая строка — шапка. Объединённые ячейки не передаются:
	 * Markdown их не знает, каждая ячейка занимает один столбец.
	 *
	 * @param array{rows:array<int,array<int,string>>,align:array<int,string>} $tbl Таблица.
	 */
	private static function table_markdown( array $tbl ): string {
		$rows = $tbl['rows'];
		if ( ! $rows ) {
			return '';
		}
		$cols = 1;
		foreach ( $rows as $row ) {
			$cols = max( $cols, count( $row ) );
		}
		$line = static function ( array $row ) use ( $cols ): string {
			$row = array_pad( $row, $cols, '' );
			return '| ' . implode( ' | ', array_map( static fn( string $c ): string => '' === $c ? ' ' : $c, $row ) ) . ' |';
		};
		$sep  = array();
		for ( $i = 0; $i < $cols; $i++ ) {
			$al    = $tbl['align'][ $i ] ?? '';
			$sep[] = 'center' === $al ? ':---:' : ( 'right' === $al ? '---:' : ( 'left' === $al ? ':---' : '---' ) );
		}
		$out = array( $line( array_shift( $rows ) ), '| ' . implode( ' | ', $sep ) . ' |' );
		foreach ( $rows as $row ) {
			$out[] = $line( $row );
		}
		return implode( "\n", $out );
	}

	/**
	 * Строка Markdown, начинающаяся с «|»: ячейки (экранированная «\|» остаётся в ячейке). null, если строка не табличная.
	 *
	 * @param string $line Строка.
	 * @return array<int,string>|null
	 */
	private static function table_cells( string $line ): ?array {
		$line = trim( $line );
		if ( '' === $line || '|' !== $line[0] ) {
			return null;
		}
		$cells = array();
		$buf   = '';
		$n     = strlen( $line );
		for ( $i = 1; $i < $n; $i++ ) {
			$c = $line[ $i ];
			if ( '\\' === $c && $i + 1 < $n ) {
				$buf .= $c . $line[ ++$i ];
			} elseif ( '|' === $c ) {
				$cells[] = trim( $buf );
				$buf     = '';
			} else {
				$buf .= $c;
			}
		}
		if ( '' !== trim( $buf ) ) {
			$cells[] = trim( $buf );
		}
		return $cells;
	}

	/**
	 * Строка-разделитель шапки таблицы («---», «:---:», «---:»): выравнивание по столбцам или null, если это не разделитель.
	 *
	 * @param array<int,string> $cells Ячейки строки.
	 * @return array<int,string>|null
	 */
	private static function table_align( array $cells ): ?array {
		$out = array();
		foreach ( $cells as $c ) {
			if ( 1 !== preg_match( '/^(:?)-+(:?)$/', $c, $m ) ) {
				return null;
			}
			$out[] = ':' === $m[1] && ':' === $m[2] ? 'center' : ( ':' === $m[2] ? 'right' : ( ':' === $m[1] ? 'left' : '' ) );
		}
		return $out ? $out : null;
	}

	/**
	 * Таблица Markdown → HTML. Лишние ячейки строки отбрасываются, недостающие добавляются пустыми.
	 *
	 * @param array<int,string> $head  Ячейки шапки.
	 * @param array<int,string> $align Выравнивание столбцов.
	 * @param array<int,array<int,string>> $body Строки.
	 */
	private static function table_html( array $head, array $align, array $body ): string {
		$cols = count( $head );
		$cell = static function ( string $tag, string $text, string $al ): string {
			return '<' . $tag . ( '' !== $al ? ' data-align="' . $al . '"' : '' ) . '><p>' . self::inline( $text ) . '</p></' . $tag . '>';
		};
		$out  = '<table><thead><tr>';
		for ( $i = 0; $i < $cols; $i++ ) {
			$out .= $cell( 'th', $head[ $i ], $align[ $i ] ?? '' );
		}
		$out .= '</tr></thead><tbody>';
		foreach ( $body as $row ) {
			$out .= '<tr>';
			for ( $i = 0; $i < $cols; $i++ ) {
				$out .= $cell( 'td', $row[ $i ] ?? '', $align[ $i ] ?? '' );
			}
			$out .= '</tr>';
		}
		return $out . '</tbody></table>';
	}

	/**
	 * Значение атрибута в двойных кавычках (Sanitizer всегда отдаёт такие); пусто, если атрибута нет.
	 *
	 * @param string $attrs Хвост тега.
	 * @param string $name  Имя атрибута.
	 */
	private static function attr( string $attrs, string $name ): string {
		$at = strpos( $attrs, ' ' . $name . '="' );
		if ( false === $at ) {
			return '';
		}
		$from = $at + strlen( $name ) + 3;
		$to   = strpos( $attrs, '"', $from );
		return false === $to ? '' : substr( $attrs, $from, $to - $from );
	}

	/**
	 * Одна строка обычного текста для блока Markdown: знаки разметки и начало, похожее на список, экранируются (импорт вернёт её дословно).
	 *
	 * @param string $text Текст в одну строку.
	 */
	public static function plain( string $text ): string {
		return self::shield( self::esc( $text ) );
	}

	/**
	 * Экранирование обычного текста.
	 *
	 * @param string $text Текст.
	 */
	private static function esc( string $text ): string {
		$out = '';
		$n   = strlen( $text );
		for ( $i = 0; $i < $n; $i++ ) {
			$c    = $text[ $i ];
			$out .= false !== strpos( self::ALWAYS, $c ) ? '\\' . $c : $c;
		}
		return $out;
	}

	/**
	 * Адрес ссылки в скобках: пробелы, скобки и обратная черта кодируются.
	 *
	 * @param string $url Адрес.
	 */
	private static function url_out( string $url ): string {
		return strtr(
			$url,
			array(
				'%'  => '%25',
				' '  => '%20',
				'('  => '%28',
				')'  => '%29',
				'\\' => '%5C',
				"\n" => '',
				"\r" => '',
			)
		);
	}

	/**
	 * Строки блока: перенос строки внутри блока — обратная черта в конце строки; начало строки, похожее на список, экранируется.
	 *
	 * @param string $text  Накопленный текст с «\n» на месте переносов.
	 * @param bool   $item  Пункт списка: первая строка не экранируется (перед ней стоит маркер).
	 * @param string $pad   Отступ продолжения (пункт списка).
	 */
	private static function lines_of( string $text, bool $item, string $pad = '' ): string {
		$parts = explode( "\n", $text );
		$last  = count( $parts ) - 1;
		foreach ( $parts as $i => $line ) {
			if ( ! ( $item && 0 === $i ) ) {
				$line = self::shield( $line );
			}
			$parts[ $i ] = ( $i > 0 ? $pad : '' ) . $line . ( $i < $last ? '\\' : '' );
		}
		return implode( "\n", $parts );
	}

	/**
	 * Начало строки «- », «+ », «1. » читалось бы как список: знак экранируется.
	 *
	 * @param string $line Строка.
	 */
	private static function shield( string $line ): string {
		$c = $line[0] ?? '';
		if ( '|' === $c ) {
			return '\\' . $line;
		}
		$hashes = strspn( $line, '#' );
		if ( $hashes >= 1 && $hashes <= 4 && ' ' === ( $line[ $hashes ] ?? '' ) ) {
			return '\\' . $line;
		}
		if ( ( '-' === $c || '+' === $c ) && ' ' === ( $line[1] ?? '' ) ) {
			return '\\' . $line;
		}
		$digits = strspn( $line, '0123456789' );
		if ( $digits > 0 && $digits < 10 && '.' === ( $line[ $digits ] ?? '' ) && ' ' === ( $line[ $digits + 1 ] ?? '' ) ) {
			return substr( $line, 0, $digits ) . '\\' . substr( $line, $digits );
		}
		return $line;
	}

	/**
	 * Блок промта в ограде: ограда длиннее любой цепочки обратных кавычек внутри текста.
	 *
	 * @param string $title Название промта.
	 * @param string $text  Текст.
	 */
	private static function fence( string $title, string $text ): string {
		$run = 0;
		$max = 0;
		$n   = strlen( $text );
		for ( $i = 0; $i < $n; $i++ ) {
			$run = '`' === $text[ $i ] ? $run + 1 : 0;
			$max = max( $max, $run );
		}
		$bar   = str_repeat( '`', max( 3, $max + 1 ) );
		$title = trim( (string) preg_replace( '/\s+/u', ' ', $title ) );
		return $bar . 'промт' . ( '' !== $title ? ' ' . $title : '' ) . "\n" . str_replace( "\r", '', $text ) . "\n" . $bar;
	}

	/**
	 * Markdown → HTML для очистки (Sanitizer::clean) и записи.
	 *
	 * @param string $md Строки через «\n» (отступ блока уже снят).
	 */
	public static function to_html( string $md ): string {
		$lines  = explode( "\n", str_replace( "\r", '', $md ) );
		$total  = count( $lines );
		$out    = '';
		$para   = array();
		$stack  = array();
		$item   = null;
		$close  = static function ( int $keep ) use ( &$stack, &$out, &$item ): void {
			while ( count( $stack ) > $keep ) {
				$top = array_pop( $stack );
				if ( null !== $item && $item['depth'] === count( $stack ) ) {
					$out .= '<p>' . self::inline( $item['text'] ) . '</p>';
					$item = null;
				}
				$out .= '</li></' . ( $top['ol'] ? 'ol' : 'ul' ) . '>';
			}
		};
		$flush  = static function () use ( &$para, &$out ): void {
			if ( $para ) {
				$out .= '<p>' . self::inline( implode( "\n", $para ) ) . '</p>';
				$para = array();
			}
		};
		$settle = static function () use ( &$item, &$out ): void {
			if ( null !== $item ) {
				$out .= '<p>' . self::inline( $item['text'] ) . '</p>';
				$item = null;
			}
		};
		for ( $i = 0; $i < $total; $i++ ) {
			$line = $lines[ $i ];
			if ( '' === trim( $line ) ) {
				$flush();
				$settle();
				$close( 0 );
				continue;
			}
			$fence = self::fence_open( $line );
			if ( null !== $fence ) {
				$flush();
				$settle();
				$close( 0 );
				$body = array();
				for ( ++$i; $i < $total; $i++ ) {
					if ( self::fence_close( $lines[ $i ], $fence['len'] ) ) {
						break;
					}
					$body[] = $lines[ $i ];
				}
				$out .= '<div data-type="prompt" data-title="' . self::h( mb_substr( $fence['title'], 0, 255 ) ) . '"><pre>' . self::h( implode( "\n", $body ) ) . '</pre></div>';
				continue;
			}
			$hn = strspn( $line, '#' );
			if ( $hn >= 1 && $hn <= 4 && ' ' === ( $line[ $hn ] ?? '' ) && '' !== trim( substr( $line, $hn ) ) ) {
				$flush();
				$settle();
				$close( 0 );
				$level = max( 2, $hn );
				$out  .= '<h' . $level . '>' . self::inline( trim( substr( $line, $hn ) ) ) . '</h' . $level . '>';
				continue;
			}
			$head = self::table_cells( $line );
			$sep  = null !== $head && $i + 1 < $total ? self::table_cells( $lines[ $i + 1 ] ) : null;
			$als  = null !== $sep ? self::table_align( $sep ) : null;
			if ( null !== $als && $head ) {
				$flush();
				$settle();
				$close( 0 );
				$body = array();
				for ( $i += 2; $i < $total && null !== self::table_cells( $lines[ $i ] ); $i++ ) {
					$body[] = self::table_cells( $lines[ $i ] );
				}
				--$i;
				$out .= self::table_html( $head, $als, $body );
				continue;
			}
			$li = self::list_item( $line );
			if ( null !== $li ) {
				$flush();
				$settle();
				$level = min( $li['level'], count( $stack ), self::DEPTH - 1 );
				if ( $level < count( $stack ) - 1 ) {
					$close( $level + 1 );
				}
				$kind = $li['task'] ? 'task' : ( $li['ol'] ? 'ol' : 'ul' );
				if ( $level === count( $stack ) - 1 && $stack[ $level ]['kind'] !== $kind ) {
					$close( $level );
				}
				if ( $level === count( $stack ) ) {
					$out    .= $li['task'] ? '<ul data-type="taskList">' : ( $li['ol'] ? '<ol>' : '<ul>' );
					$stack[] = array(
						'kind' => $kind,
						'ol'   => $li['ol'],
					);
				} else {
					$out .= '</li>';
				}
				$out .= $li['task'] ? '<li data-type="taskItem" data-checked="' . ( $li['done'] ? 'true' : 'false' ) . '">' : '<li>';
				$item = array(
					'depth' => $level,
					'text'  => $li['text'],
				);
				continue;
			}
			if ( null !== $item && ' ' === $line[0] ) {
				$item['text'] .= "\n" . ltrim( $line );
				continue;
			}
			$settle();
			$close( 0 );
			$para[] = $line;
		}
		$flush();
		$settle();
		$close( 0 );
		return $out;
	}

	/**
	 * Строка — начало ограды промта: три и больше «`», слово «промт», название.
	 *
	 * @param string $line Строка.
	 * @return array{len:int,title:string}|null
	 */
	private static function fence_open( string $line ): ?array {
		$len = strspn( $line, '`' );
		if ( $len < 3 || strpos( $line, 'промт', $len ) !== $len ) {
			return null;
		}
		$rest = substr( $line, $len + strlen( 'промт' ) );
		if ( '' !== $rest && ' ' !== $rest[0] ) {
			return null;
		}
		return array(
			'len'   => $len,
			'title' => trim( $rest ),
		);
	}

	/**
	 * Строка закрывает ограду: только обратные кавычки, не меньше, чем в начале.
	 *
	 * @param string $line Строка.
	 * @param int    $len  Длина открывающей ограды.
	 */
	private static function fence_close( string $line, int $len ): bool {
		$line = rtrim( $line );
		return strlen( $line ) >= $len && strspn( $line, '`' ) === strlen( $line );
	}

	/**
	 * Строка — пункт списка: «- », «* », «+ », «1. », с отметкой «[ ]» или «[x]».
	 *
	 * @param string $line Строка.
	 * @return array{level:int,ol:bool,task:bool,done:bool,text:string}|null
	 */
	private static function list_item( string $line ): ?array {
		$pad = strspn( $line, ' ' );
		$c   = $line[ $pad ] ?? '';
		$ol  = false;
		if ( ( '-' === $c || '*' === $c || '+' === $c ) && ' ' === ( $line[ $pad + 1 ] ?? '' ) ) {
			$rest = substr( $line, $pad + 2 );
		} else {
			$digits = strspn( $line, '0123456789', $pad );
			if ( $digits < 1 || $digits > 9 || '.' !== ( $line[ $pad + $digits ] ?? '' ) || ' ' !== ( $line[ $pad + $digits + 1 ] ?? '' ) ) {
				return null;
			}
			$ol   = true;
			$rest = substr( $line, $pad + $digits + 2 );
		}
		$task = false;
		$done = false;
		$mark = substr( $rest, 0, 4 );
		if ( ! $ol && ( '[ ] ' === $mark || '[x] ' === $mark || '[X] ' === $mark ) ) {
			$task = true;
			$done = '[ ] ' !== $mark;
			$rest = substr( $rest, 4 );
		}
		return array(
			'level' => intdiv( $pad, 2 ),
			'ol'    => $ol,
			'task'  => $task,
			'done'  => $done,
			'text'  => $rest,
		);
	}

	/**
	 * Текст со строчной разметкой → HTML. Знаки без пары остаются текстом, вложенность всегда правильная.
	 *
	 * @param string $s       Текст; «\n» — перенос строки внутри блока.
	 * @param bool   $in_link Текст ссылки: вложенные ссылки не разбираются.
	 */
	private static function inline( string $s, bool $in_link = false ): string {
		$tokens = array();
		$buf    = '';
		$n      = strlen( $s );
		$dead   = array(
			'`' => -1,
			'[' => -1,
		);
		$text   = static function () use ( &$buf, &$tokens ): void {
			if ( '' !== $buf ) {
				$tokens[] = array( 't', $buf );
				$buf      = '';
			}
		};
		for ( $i = 0; $i < $n; ) {
			$c = $s[ $i ];
			if ( '\\' === $c ) {
				$next = $s[ $i + 1 ] ?? '';
				if ( '' !== $next && false !== strpos( self::ESCAPABLE, $next ) ) {
					$buf .= $next;
					$i   += 2;
					continue;
				}
				if ( "\n" === $next || ( '' === $next && $i + 1 === $n ) ) {
					$text();
					if ( "\n" === $next ) {
						$tokens[] = array( 'h', '<br>' );
					}
					$i += 2;
					continue;
				}
				$buf .= $c;
				++$i;
				continue;
			}
			if ( '`' === $c || ( '[' === $c && ! $in_link ) ) {
				// Неудачный разбор запоминается: следующие знаки до той же точки обречены так же (иначе длинная строка из «[» — квадрат).
				$end = $i > $dead[ $c ] ? self::span_end( $s, $i, $c ) : array( null, $dead[ $c ] );
				if ( null !== $end[0] ) {
					$text();
					$tokens[] = array( 'h', $end[0] );
					$i        = $end[1];
					continue;
				}
				$dead[ $c ] = $end[1];
				$buf       .= $c;
				++$i;
				continue;
			}
			$two = substr( $s, $i, 2 );
			if ( '~~' === $two || '==' === $two ) {
				$text();
				$tokens[] = array( 'm', $two );
				$i       += 2;
				continue;
			}
			if ( '*' === $c ) {
				$text();
				$run = strspn( $s, '*', $i );
				$end = $i + $run;
				$out = array();
				for ( ; $run >= 4; $run -= 2 ) {
					$out[] = '**';
				}
				if ( 3 === $run ) {
					// «***» — это «**» и «*»; порядок зависит от того, открывает серия или закрывает.
					$shut  = $i > 0 && ! ctype_space( $s[ $i - 1 ] ) && ( $end >= $n || ctype_space( $s[ $end ] ) || ctype_punct( $s[ $end ] ) );
					$out[] = $shut ? '*' : '**';
					$out[] = $shut ? '**' : '*';
				} elseif ( 2 === $run ) {
					$out[] = '**';
				} elseif ( 1 === $run ) {
					$out[] = '*';
				}
				foreach ( $out as $mark ) {
					$tokens[] = array( 'm', $mark );
				}
				$i = $end;
				continue;
			}
			$buf .= "\n" === $c ? ' ' : $c;
			++$i;
		}
		$text();
		return self::pair( $tokens );
	}

	/**
	 * Код `…` или ссылка […](…) с началом в $at: готовый HTML и позиция после. При неудаче html = null, а позиция — до какого места
	 * любой следующий такой же знак заведомо тоже не сложится (чтобы длинная строка не разбиралась заново на каждом знаке).
	 *
	 * @param string $s  Текст.
	 * @param int    $at Позиция открывающего знака.
	 * @param string $c  «`» или «[».
	 * @return array{0:?string,1:int}
	 */
	private static function span_end( string $s, int $at, string $c ): array {
		$close = '`' === $c ? '`' : ']';
		$n     = strlen( $s );
		$inner = '';
		$raw   = '';
		for ( $j = $at + 1; $j < $n; $j++ ) {
			$ch = $s[ $j ];
			if ( '\\' === $ch && $j + 1 < $n && false !== strpos( self::ESCAPABLE, $s[ $j + 1 ] ) ) {
				$inner .= $s[ $j + 1 ];
				$raw   .= $ch . $s[ $j + 1 ];
				++$j;
				continue;
			}
			if ( $ch === $close ) {
				break;
			}
			$inner .= $ch;
			$raw   .= $ch;
		}
		if ( $j >= $n ) {
			return array( null, $n );
		}
		if ( '`' === $c ) {
			return '' === $inner ? array( null, $j ) : array( '<code>' . self::h( $inner ) . '</code>', $j + 1 );
		}
		if ( '(' !== ( $s[ $j + 1 ] ?? '' ) ) {
			return array( null, $j );
		}
		$to = strpos( $s, ')', $j + 2 );
		if ( false === $to ) {
			return array( null, $n );
		}
		$url = trim( substr( $s, $j + 2, $to - $j - 2 ) );
		if ( '' === $url || strlen( $url ) > 1000 || strcspn( $url, " \t\n\"<>" ) !== strlen( $url ) ) {
			return array( null, $j );
		}
		return array( '<a href="' . self::h( rawurldecode( $url ) ) . '">' . self::inline( $raw, true ) . '</a>', $to + 1 );
	}

	/**
	 * Парные знаки разметки → теги; непарные — текст.
	 *
	 * @param list<array{0:string,1:string}> $tokens Куски: текст (t), готовый HTML (h), знак разметки (m).
	 */
	private static function pair( array $tokens ): string {
		$tags  = array(
			'**' => 'strong',
			'*'  => 'em',
			'~~' => 's',
			'==' => 'mark',
		);
		$stack = array();
		$role  = array();
		foreach ( $tokens as $i => $tok ) {
			if ( 'm' !== $tok[0] ) {
				continue;
			}
			$found = null;
			for ( $k = count( $stack ) - 1; $k >= 0; $k-- ) {
				if ( $tokens[ $stack[ $k ] ][1] === $tok[1] ) {
					$found = $k;
					break;
				}
			}
			if ( null === $found ) {
				$stack[] = $i;
				continue;
			}
			$role[ $stack[ $found ] ] = 'open';
			$role[ $i ]               = 'close';
			$stack                    = array_slice( $stack, 0, $found );
		}
		$out = '';
		foreach ( $tokens as $i => $tok ) {
			if ( 't' === $tok[0] ) {
				$out .= self::h( $tok[1] );
			} elseif ( 'h' === $tok[0] ) {
				$out .= $tok[1];
			} elseif ( isset( $role[ $i ] ) ) {
				$out .= ( 'open' === $role[ $i ] ? '<' : '</' ) . $tags[ $tok[1] ] . '>';
			} else {
				$out .= self::h( $tok[1] );
			}
		}
		return $out;
	}

	/**
	 * Текст для HTML.
	 *
	 * @param string $text Текст.
	 */
	private static function h( string $text ): string {
		return htmlspecialchars( $text, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8' );
	}
}
