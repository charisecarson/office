<?php
/**
 * Очистка HTML заметок по белому списку (ТЗ, 7.4) и подготовка к показу.
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

/**
 * Клиенту не доверяем: всё, чего нет в списке, вырезается. Адреса картинок — только /file/{id}-{токен}/….
 */
final class Sanitizer {

	public const MAX = 1000000;

	/**
	 * Больше ячеек в одной таблице не хранится: лишние строки отбрасываются. Тот же предел — в `editor/clean.js` и при вставке.
	 */
	public const MAX_CELLS = 2500;

	private const FILE_SRC = '~^/file/(\d+)-([0-9a-f]{32})/[^"\s<>]*\z~';

	/**
	 * Невидимые управляющие символы: C0 (кроме табуляции и переводов строк), DEL и C1 (U+007F–U+009F, в том числе U+0085), метки
	 * направления U+061C, U+200E, U+200F, смена направления U+202A–U+202E и U+2066–U+2069, U+FEFF. U+200D и U+200C остаются:
	 * без них ломаются эмодзи из нескольких знаков и сложные письменности. Тот же набор — в `editor/clean.js`.
	 */
	private const INVISIBLE = '/[\x00-\x08\x0B\x0C\x0E-\x1F\x{007F}-\x{009F}\x{061C}\x{200E}\x{200F}\x{202A}-\x{202E}\x{2066}-\x{2069}\x{FEFF}]/u';

	/**
	 * Фон ячейки таблицы: только имена из набора, цвета даёт тема (ТЗ, 7.4). Тот же список — в `editor/clean.js`.
	 */
	public const CELL_BG = array( 'grey', 'yellow', 'sand', 'red', 'green', 'teal', 'blue', 'violet' );

	/**
	 * Выравнивание текста в ячейке.
	 */
	public const CELL_ALIGN = array( 'left', 'center', 'right' );

	/**
	 * Теги, которые остаются в комментарии: то, что умеет облегчённый редактор (ТЗ, 3.9). Таблиц, блоков div, картинок и линий нет.
	 */
	private const COMMENT_TAGS = array( 'p', 'br', 'h2', 'h3', 'h4', 'strong', 'em', 's', 'code', 'pre', 'ul', 'ol', 'li', 'blockquote', 'a' );

	/**
	 * Теги «Общего списка»: абзацы, списки (в том числе с галочками), ссылки, выделение. Заголовков, цитат, кода, таблиц, картинок и блоков нет.
	 */
	private const LIST_TAGS = array( 'p', 'br', 'strong', 'em', 's', 'mark', 'code', 'ul', 'ol', 'li', 'a' );

	/**
	 * Теги длинного текста страницы «Стена»: как у «Общего списка» плюс блок промта (div с data-type и pre), заголовки h2–h4 и таблицы.
	 */
	private const WALL_TAGS = array( 'p', 'br', 'h2', 'h3', 'h4', 'strong', 'em', 's', 'mark', 'code', 'ul', 'ol', 'li', 'a', 'div', 'pre', 'table', 'colgroup', 'col', 'thead', 'tbody', 'tr', 'th', 'td' );

	/**
	 * Белый список для wp_kses.
	 *
	 * @param string $profile Профиль: post (заметка), comment (комментарий), list (общий список).
	 * @return array<string,array<string,bool>>
	 */
	private static function allowed( string $profile = 'post' ): array {
		$span = array(
			'colspan'    => true,
			'rowspan'    => true,
			'colwidth'   => true,
			'data-align' => true,
			'data-bg'    => true,
		);
		$all  = array(
			'p'          => array(),
			'br'         => array(),
			'h2'         => array(),
			'h3'         => array(),
			'h4'         => array(),
			'strong'     => array(),
			'em'         => array(),
			's'          => array(),
			'mark'       => array(),
			'code'       => array(),
			'pre'        => array(),
			'ul'         => array( 'data-type' => true ),
			'ol'         => array(),
			'li'         => array(
				'data-type'    => true,
				'data-checked' => true,
			),
			'blockquote' => array(),
			'hr'         => array(),
			'a'          => array( 'href' => true ),
			'img'        => array(
				'src' => true,
				'alt' => true,
			),
			'table'      => array( 'style' => true ),
			'colgroup'   => array(),
			'col'        => array( 'style' => true ),
			'thead'      => array(),
			'tbody'      => array(),
			'tr'         => array(),
			'th'         => $span,
			'td'         => $span,
			'details'    => array(),
			'summary'    => array(),
			'div'        => array(
				'data-type'  => true,
				'data-title' => true,
				'data-url'   => true,
				'data-kind'  => true,
			),
		);
		if ( 'comment' === $profile ) {
			return array_intersect_key( $all, array_flip( self::COMMENT_TAGS ) );
		}
		if ( 'wall' === $profile ) {
			return array_intersect_key( $all, array_flip( self::WALL_TAGS ) );
		}
		return 'list' === $profile ? array_intersect_key( $all, array_flip( self::LIST_TAGS ) ) : $all;
	}

	/**
	 * Очищенный HTML для хранения.
	 *
	 * @param string $html    Что прислал клиент.
	 * @param bool   $comment Профиль комментария: только теги облегчённого редактора.
	 * @param bool   $list    Профиль общего списка: абзацы, списки с галочками, ссылки, выделение.
	 * @param bool   $prompt  К профилю общего списка добавляется блок промта (длинный текст страницы «Стена»); без $list не действует.
	 */
	public static function clean( string $html, bool $comment = false, bool $list = false, bool $prompt = false ): string {
		$html = self::strip_invisible( $html );
		$html = self::drop_raw_text( $html );
		$profile = $list ? ( $prompt ? 'wall' : 'list' ) : ( $comment ? 'comment' : 'post' );
		$html = wp_kses( $html, self::allowed( $profile ), array( 'http', 'https', 'mailto', 'tel' ) );
		// kses оставляет регистр тегов как был: <TABLE>…</TABLE> без этого не находятся ни парой, ни обёрткой таблицы.
		$html = (string) preg_replace_callback( '~</?[A-Za-z][A-Za-z0-9]*~', static fn( array $m ): string => strtolower( $m[0] ), $html );
		$html = self::clean_tables( $html );

		$html = (string) preg_replace_callback( '~<div\b([^>]*)>~i', array( self::class, 'clean_div' ), $html );
		$html = (string) preg_replace_callback( '~<img\b([^>]*)>~i', array( self::class, 'clean_img' ), $html );
		$html = (string) preg_replace_callback( '~<a\b([^>]*)>~i', array( self::class, 'clean_link' ), $html );
		$html = (string) preg_replace_callback( '~<(table|col)\b([^>]*)>~i', array( self::class, 'clean_style' ), $html );
		$html = (string) preg_replace_callback( '~<(td|th)\b([^>]*)>~i', array( self::class, 'clean_cell' ), $html );
		$html = (string) preg_replace_callback(
			'~<(ul|li)\b([^>]*)>~i',
			static fn( array $m ): string => self::clean_task( $m, $comment ),
			$html
		);

		return trim( $html );
	}

	/**
	 * Убирает невидимые управляющие символы и их числовые записи (&#x202E; и &#8238;: браузер превратит их обратно в символ).
	 *
	 * @param string $text Текст или HTML.
	 */
	public static function strip_invisible( string $text ): string {
		$text = wp_check_invalid_utf8( $text );
		$text = (string) preg_replace( self::INVISIBLE, '', $text );
		if ( false === strpos( $text, '&#' ) ) {
			return $text;
		}
		return (string) preg_replace_callback(
			'~&#(?:[xX]0*([0-9a-fA-F]{1,6})|0*([0-9]{1,7}));?~',
			static function ( array $m ): string {
				$code = '' !== ( $m[1] ?? '' ) ? hexdec( $m[1] ) : (int) $m[2];
				$char = $code > 0 && $code <= 0x10FFFF ? mb_chr( $code, 'UTF-8' ) : '';
				return '' !== $char && preg_match( self::INVISIBLE, $char ) ? '' : $m[0];
			},
			$text
		);
	}

	/**
	 * Markdown, который хранится рядом с HTML (для выгрузки и сравнения версий): без невидимых управляющих символов, без картинок
	 * не из файлов приложения (в очищенном HTML их нет, и в выгрузке они не должны появиться), не длиннее предела. Строки внутри
	 * блоков кода не трогаются.
	 *
	 * @param string $md  Markdown от редактора.
	 * @param int    $max Предел в знаках.
	 */
	public static function clean_md( string $md, int $max ): string {
		$md = self::strip_invisible( $md );
		if ( false !== strpos( $md, '![' ) ) {
			$fence = null;
			$lines = explode( "\n", $md );
			foreach ( $lines as $i => $line ) {
				if ( preg_match( '#^ {0,3}(`{3,}|~{3,})(.*)$#', $line, $m ) ) {
					if ( null === $fence ) {
						$fence = array( $m[1][0], strlen( $m[1] ) );
					} elseif ( $m[1][0] === $fence[0] && strlen( $m[1] ) >= $fence[1] && '' === trim( $m[2] ) ) {
						$fence = null;
					}
					continue;
				}
				if ( null === $fence && false !== strpos( $line, '![' ) ) {
					$lines[ $i ] = (string) preg_replace( '~!\[[^\]]{0,500}\]\(\s*<?(?!/file/)[^)]*\)~', '', $line );
				}
			}
			$md = implode( "\n", $lines );
		}
		return mb_substr( $md, 0, $max, 'UTF-8' );
	}

	/**
	 * Теги script и style вместе с содержимым: kses убирает сами теги, а код между ними оставил бы текстом поста. В редакторе
	 * (`editor/clean.js`) содержимое этих тегов тоже убирается целиком. Без закрывающего тега убирается всё до конца, как в браузере.
	 * Один проход без ленивой регулярки: на тысячах «<script>» она работала бы квадратично.
	 *
	 * @param string $html HTML.
	 */
	private static function drop_raw_text( string $html ): string {
		if ( ! preg_match( '~<(?:script|style)(?=[\s/>])~i', $html ) ) {
			return $html;
		}
		$out = '';
		$pos = 0;
		$len = strlen( $html );
		while ( preg_match( '~<(script|style)(?=[\s/>])~i', $html, $open, PREG_OFFSET_CAPTURE, $pos ) ) {
			$start = (int) $open[0][1];
			$out  .= substr( $html, $pos, $start - $pos );
			$from  = $start + strlen( $open[0][0] );
			if ( ! preg_match( '~</' . strtolower( $open[1][0] ) . '(?=[\s/>])[^>]*>~i', $html, $close, PREG_OFFSET_CAPTURE, $from ) ) {
				$pos = $len;
				break;
			}
			$pos = (int) $close[0][1] + strlen( $close[0][0] );
		}
		return $out . substr( $html, $pos );
	}

	/**
	 * Размер очищенного HTML в знаках: больше MAX не хранится. Проверять нужно после очистки: до неё « < » занимает один знак,
	 * а после — четыре («&lt;»).
	 *
	 * @param string $html Очищенный HTML.
	 */
	public static function too_big( string $html ): bool {
		return mb_strlen( $html, 'UTF-8' ) > self::MAX;
	}

	/**
	 * Структура таблиц. Ячейка редактора хранит абзацы и списки, поэтому: вложенные таблицы раскрываются (остаётся текст),
	 * ячейки и строки вне таблицы убираются, заголовки и код в ячейке становятся абзацами, блоки div, details, цитаты, линии
	 * и картинки в ячейке убираются. В таблице не больше MAX_CELLS ячеек: лишние строки отбрасываются.
	 *
	 * @param string $html HTML после wp_kses.
	 */
	private static function clean_tables( string $html ): string {
		if ( ! preg_match( '~</?(?:table|thead|tbody|tr|td|th|colgroup|col)\b~i', $html ) ) {
			return $html;
		}
		$parts = preg_split( '~(</?(?:table|thead|tbody|tr|td|th|colgroup|col|h[2-4]|blockquote|pre|div|details|summary|hr|img)\b[^>]*>)~i', $html, -1, PREG_SPLIT_DELIM_CAPTURE );
		if ( ! is_array( $parts ) ) {
			return $html;
		}
		$structure = array( 'table', 'thead', 'tbody', 'tr', 'td', 'th', 'colgroup', 'col' );
		$out       = '';
		$depth     = 0;
		$cells     = 0;
		$row_at    = 0;
		$in_cell   = false;
		$skipping  = false;
		foreach ( $parts as $i => $part ) {
			if ( 0 === $i % 2 ) {
				if ( ! $skipping ) {
					$out .= $part;
				}
				continue;
			}
			if ( ! preg_match( '~^<(/?)([a-z0-9]+)~i', $part, $m ) ) {
				continue;
			}
			$close = '/' === $m[1];
			$name  = strtolower( $m[2] );
			if ( 'table' === $name ) {
				if ( ! $close ) {
					++$depth;
					if ( 1 === $depth ) {
						$out     .= $part;
						$cells    = 0;
						$row_at   = strlen( $out );
						$in_cell  = false;
						$skipping = false;
					}
				} elseif ( $depth > 0 ) {
					if ( 1 === $depth ) {
						$out     .= $skipping ? '</tbody></table>' : $part;
						$skipping = false;
						$in_cell  = false;
					}
					--$depth;
				}
				continue;
			}
			if ( in_array( $name, $structure, true ) ) {
				if ( 1 !== $depth ) {
					if ( $depth > 1 && $close && ! $skipping && in_array( $name, array( 'td', 'th' ), true ) ) {
						$out .= ' ';
					}
					continue;
				}
				if ( $skipping ) {
					continue;
				}
				if ( 'tr' === $name && ! $close ) {
					$row_at = strlen( $out );
				}
				if ( 'td' === $name || 'th' === $name ) {
					$in_cell = ! $close;
					if ( ! $close && ++$cells > self::MAX_CELLS ) {
						$out      = substr( $out, 0, $row_at );
						$skipping = true;
						$in_cell  = false;
						continue;
					}
				}
				$out .= $part;
				continue;
			}
			// Блоки, которых в ячейке быть не может.
			if ( $skipping ) {
				continue;
			}
			if ( $depth >= 1 && $in_cell ) {
				if ( in_array( $name, array( 'h2', 'h3', 'h4', 'pre' ), true ) ) {
					$out .= $close ? '</p>' : '<p>';
				}
				continue;
			}
			$out .= $part;
		}
		// Таблица без закрывающего тега: закрывается, иначе обёртка таблицы в render() осталась бы открытой.
		if ( $depth > 0 ) {
			$out .= $skipping ? '</tbody></table>' : '</table>';
		}
		return $out;
	}

	/**
	 * Ссылка: только http, https, mailto и tel. Относительные адреса и «//узел» теряют href: ссылка на чужой узел
	 * без протокола открылась бы в том же окне как «своя».
	 *
	 * @param string[] $m Совпадение.
	 */
	private static function clean_link( array $m ): string {
		$href = self::attr( $m[1], 'href' );
		if ( null === $href || ! preg_match( '~^(?:https?://|mailto:|tel:)~i', html_entity_decode( $href, ENT_QUOTES, 'UTF-8' ) ) ) {
			return '<a>';
		}
		return '<a href="' . $href . '">';
	}

	/**
	 * Таблица и колонка: из style остаются только ширина в px или % (так её пишет редактор). Остальное, например
	 * position:fixed или background:url(), вырезается: этим можно закрыть экран владелицы или посылать запросы на чужой узел.
	 *
	 * @param string[] $m Совпадение.
	 */
	private static function clean_style( array $m ): string {
		$style = self::attr( $m[2], 'style' );
		$out   = array();
		if ( null !== $style && preg_match_all( '~(?:^|;)\s*(width|min-width)\s*:\s*(\d{1,4}(?:\.\d{1,2})?(?:px|%))\s*(?=;|\z)~i', html_entity_decode( $style, ENT_QUOTES, 'UTF-8' ), $found, PREG_SET_ORDER ) ) {
			foreach ( $found as $decl ) {
				$out[] = strtolower( $decl[1] ) . ':' . strtolower( $decl[2] );
			}
		}
		return '<' . strtolower( $m[1] ) . ( $out ? ' style="' . esc_attr( implode( ';', $out ) ) . '"' : '' ) . '>';
	}

	/**
	 * Ячейка: colspan и rowspan — числа 1–99, colwidth — числа через запятую. Огромный rowspan вешает вёрстку браузера.
	 * Выравнивание и фон — только значения из CELL_ALIGN и CELL_BG: свой цвет или style в ячейку не попадает.
	 *
	 * @param string[] $m Совпадение.
	 */
	private static function clean_cell( array $m ): string {
		$out = '';
		foreach ( array( 'colspan', 'rowspan' ) as $name ) {
			$value = self::attr( $m[2], $name );
			if ( null !== $value && preg_match( '~^[1-9]\d?\z~', $value ) ) {
				$out .= ' ' . $name . '="' . $value . '"';
			}
		}
		$width = self::attr( $m[2], 'colwidth' );
		if ( null !== $width && preg_match( '~^\d{1,4}(?:,\d{1,4})*\z~', $width ) ) {
			$out .= ' colwidth="' . $width . '"';
		}
		$align = self::attr( $m[2], 'data-align' );
		if ( null !== $align && in_array( $align, self::CELL_ALIGN, true ) ) {
			$out .= ' data-align="' . $align . '"';
		}
		$bg = self::attr( $m[2], 'data-bg' );
		if ( null !== $bg && in_array( $bg, self::CELL_BG, true ) ) {
			$out .= ' data-bg="' . $bg . '"';
		}
		return '<' . strtolower( $m[1] ) . $out . '>';
	}

	/**
	 * Список с галочками: у ul только data-type="taskList", у li — data-type="taskItem" и data-checked true или false.
	 * Флажок (label, input) редактор рисует сам, в хранимый HTML он не попадает. В комментарии галочек нет.
	 *
	 * @param string[] $m       Совпадение.
	 * @param bool     $comment Профиль комментария.
	 */
	private static function clean_task( array $m, bool $comment ): string {
		$tag  = strtolower( $m[1] );
		$type = $comment ? null : self::attr( $m[2], 'data-type' );
		if ( 'ul' === $tag ) {
			return 'taskList' === $type ? '<ul data-type="taskList">' : '<ul>';
		}
		if ( 'taskItem' !== $type ) {
			return '<li>';
		}
		$checked = 'true' === self::attr( $m[2], 'data-checked' ) ? 'true' : 'false';
		return '<li data-type="taskItem" data-checked="' . $checked . '">';
	}

	/**
	 * Проверяет и нормализует ссылку Google Docs / Sheets / Slides (строго https://docs.google.com/...).
	 * Возвращает массив {kind, id, published, url, embed_preview, embed_edit} или null.
	 *
	 * @param string $raw Исходная ссылка.
	 * @return array{kind:string,id:string,published:bool,url:string,embed_preview:string,embed_edit:string}|null
	 */
	public static function parse_google_url( string $raw ): ?array {
		$raw = trim( $raw );
		if ( '' === $raw || strlen( $raw ) > 2000 || preg_match( '/[\s<>"\'`\\\\]/', $raw ) ) {
			return null;
		}
		if ( ! preg_match( '~^https://docs\.google\.com/(document|spreadsheets|presentation)/(?:u/\d+/)?d/(e/)?([A-Za-z0-9_-]{10,160})(?:/[^?#]*)?(\?[^#]*)?(#.*)?\z~i', $raw, $m ) ) {
			return null;
		}
		$kind      = strtolower( $m[1] );
		$published = '' !== ( $m[2] ?? '' );
		$id        = $m[3];
		$query     = $m[4] ?? '';
		$hash      = $m[5] ?? '';
		$gid       = '';
		if ( 'spreadsheets' === $kind ) {
			if ( preg_match( '/[?&#]gid=(\d{1,20})/', $query . $hash, $gm ) ) {
				$gid = '#gid=' . $gm[1];
			}
		}
		if ( $published ) {
			$base = 'https://docs.google.com/' . $kind . '/d/e/' . $id;
			if ( 'document' === $kind ) {
				$url     = $base . '/pub';
				$preview = $base . '/pub?embedded=true';
			} elseif ( 'spreadsheets' === $kind ) {
				$url     = $base . '/pubhtml' . $gid;
				$preview = $base . '/pubhtml?widget=true&headers=false' . $gid;
			} else {
				$url     = $base . '/pub';
				$preview = $base . '/embed?start=false&loop=false';
			}
			return array(
				'kind'          => $kind,
				'id'            => $id,
				'published'     => true,
				'url'           => $url,
				'embed_preview' => $preview,
				'embed_edit'    => $preview,
			);
		}
		$base = 'https://docs.google.com/' . $kind . '/d/' . $id;
		$url  = $base . '/edit' . $gid;
		if ( 'document' === $kind ) {
			$preview = $base . '/preview';
			$edit    = $base . '/edit?embedded=true';
		} elseif ( 'spreadsheets' === $kind ) {
			$preview = $base . '/preview' . $gid;
			$edit    = $base . '/edit?rm=minimal' . $gid;
		} else {
			$preview = $base . '/embed?start=false&loop=false';
			$edit    = $base . '/edit?rm=minimal';
		}
		return array(
			'kind'          => $kind,
			'id'            => $id,
			'published'     => false,
			'url'           => $url,
			'embed_preview' => $preview,
			'embed_edit'    => $edit,
		);
	}

	/**
	 * Подпись и иконка типа Google-документа.
	 *
	 * @param string $kind document|spreadsheets|presentation.
	 * @return array{label:string,icon:string}
	 */
	public static function google_kind_meta( string $kind ): array {
		if ( 'spreadsheets' === $kind ) {
			return array( 'label' => 'Google Таблица', 'icon' => 'table' );
		}
		if ( 'presentation' === $kind ) {
			return array( 'label' => 'Google Презентация', 'icon' => 'kanban' );
		}
		return array( 'label' => 'Google Документ', 'icon' => 'doc' );
	}

	/**
	 * Блок div: остаются только известные data-type, у промта ещё заголовок, у gdoc — проверенный URL и заголовок.
	 *
	 * @param string[] $m Совпадение.
	 */
	private static function clean_div( array $m ): string {
		$type  = self::attr( $m[1], 'data-type' );
		$title = self::attr( $m[1], 'data-title' );
		if ( 'prompt' === $type ) {
			$title = Text::line( html_entity_decode( (string) $title, ENT_QUOTES, 'UTF-8' ) );
			$title = mb_substr( $title, 0, 255, 'UTF-8' );
			return '<div data-type="prompt" data-title="' . esc_attr( $title ) . '">';
		}
		if ( 'gdoc' === $type ) {
			$raw_url = html_entity_decode( (string) self::attr( $m[1], 'data-url' ), ENT_QUOTES, 'UTF-8' );
			$parsed  = self::parse_google_url( $raw_url );
			if ( null === $parsed ) {
				return '<div>';
			}
			$title = Text::line( html_entity_decode( (string) $title, ENT_QUOTES, 'UTF-8' ) );
			$title = mb_substr( $title, 0, 160, 'UTF-8' );
			return '<div data-type="gdoc" data-kind="' . esc_attr( $parsed['kind'] ) . '" data-url="' . esc_attr( $parsed['url'] ) . '" data-title="' . esc_attr( $title ) . '">';
		}
		if ( 'detailsContent' === $type ) {
			return '<div data-type="detailsContent">';
		}
		return '<div>';
	}

	/**
	 * Картинка: только адреса файлов приложения.
	 *
	 * @param string[] $m Совпадение.
	 */
	private static function clean_img( array $m ): string {
		$src = html_entity_decode( (string) self::attr( $m[1], 'src' ), ENT_QUOTES, 'UTF-8' );
		if ( ! preg_match( self::FILE_SRC, $src ) ) {
			return '';
		}
		$alt = Text::line( html_entity_decode( (string) self::attr( $m[1], 'alt' ), ENT_QUOTES, 'UTF-8' ) );
		return '<img src="' . esc_attr( $src ) . '" alt="' . esc_attr( mb_substr( $alt, 0, 255, 'UTF-8' ) ) . '">';
	}

	/**
	 * Значение атрибута из строки атрибутов, как её собрал kses.
	 *
	 * @param string $attrs Строка атрибутов.
	 * @param string $name  Имя.
	 */
	private static function attr( string $attrs, string $name ): ?string {
		if ( preg_match( '~(?:^|\s)' . preg_quote( $name, '~' ) . '\s*=\s*(?:"([^"]*)"|\'([^\']*)\')~i', $attrs, $m ) ) {
			return '' !== ( $m[1] ?? '' ) ? $m[1] : ( $m[2] ?? '' );
		}
		return null;
	}

	/**
	 * Пустая ли заметка: нет ни текста, ни картинки, таблицы, линии.
	 *
	 * @param string $html Очищенный HTML.
	 */
	public static function is_blank( string $html ): bool {
		if ( preg_match( '~<(img|hr|table)\b|<div\b[^>]*\bdata-type="gdoc"~i', $html ) ) {
			return false;
		}
		return '' === trim( self::to_text( $html ) );
	}

	/**
	 * Чистый текст для поиска и выдержек.
	 *
	 * @param string $html Очищенный HTML.
	 */
	public static function to_text( string $html ): string {
		$html = (string) preg_replace_callback(
			'~<div\b[^>]*\bdata-type="gdoc"[^>]*></div>~i',
			static function ( array $m ): string {
				$kind  = (string) self::attr( $m[0], 'data-kind' );
				$title = html_entity_decode( (string) self::attr( $m[0], 'data-title' ), ENT_QUOTES, 'UTF-8' );
				$meta  = self::google_kind_meta( $kind );
				return '' !== trim( $title ) ? $meta['label'] . ': ' . $title . "\n" : $meta['label'] . "\n";
			},
			$html
		);
		$html = (string) preg_replace( '~</(p|li|h[2-4]|tr|blockquote|pre|div|details|summary|td|th)>|<br\s*/?>~i', "$0\n", $html );
		$text = wp_strip_all_tags( $html );
		$text = html_entity_decode( $text, ENT_QUOTES, 'UTF-8' );
		$text = (string) preg_replace( '/[ \t\x{00A0}]+/u', ' ', $text );
		$text = (string) preg_replace( '/\s*\n\s*/u', "\n", $text );
		return trim( $text );
	}

	/**
	 * Выдержка для закрепов и подсказок.
	 *
	 * @param string $text Чистый текст.
	 * @param int    $max  Длина в символах.
	 */
	public static function excerpt( string $text, int $max = 140 ): string {
		$text = trim( (string) preg_replace( '/\s+/u', ' ', $text ) );
		return mb_strlen( $text, 'UTF-8' ) > $max ? rtrim( mb_substr( $text, 0, $max, 'UTF-8' ) ) . '…' : $text;
	}

	/**
	 * Id файлов, на которые ссылаются картинки заметки.
	 *
	 * @param string $html Очищенный HTML.
	 * @return list<int>
	 */
	public static function file_ids( string $html ): array {
		$ids = array();
		if ( preg_match_all( '~<img\b[^>]*\ssrc="/file/(\d+)-[0-9a-f]{32}/~', $html, $m ) ) {
			$ids = array_values( array_unique( array_map( 'intval', $m[1] ) ) );
		}
		return $ids;
	}

	/**
	 * HTML для показа: обёртка таблиц, шапка блока промта, тело сворачиваемого блока, ссылки.
	 * Иконки — из спрайта темы (#i-prompt, #i-copy).
	 *
	 * @param string $html Очищенный HTML из базы.
	 */
	public static function render( string $html ): string {
		$html = (string) preg_replace( '~<table\b~i', '<div class="table-wrap"><table', $html );
		$html = (string) preg_replace( '~</table\s*>~i', '</table></div>', $html );
		$html = str_replace( '<div data-type="detailsContent">', '<div class="details-body">', $html );

		$html = (string) preg_replace_callback(
			'~<div data-type="prompt" data-title="([^"]*)"><pre>(.*?)</pre></div>~s',
			static function ( array $m ): string {
				$title = $m[1];
				return '<div class="prompt" data-type="prompt" data-title="' . $title . '">'
					. '<div class="prompt__bar"><svg class="icon icon--sm" aria-hidden="true" focusable="false"><use href="#i-prompt"/></svg>'
					. '<span class="prompt__title">' . $title . ' <span class="prompt__kind">промт</span></span>'
					. '<button class="prompt__copy" type="button"><svg class="icon icon--sm" aria-hidden="true" focusable="false"><use href="#i-copy"/></svg>Копировать</button></div>'
					. '<pre>' . $m[2] . '</pre></div>';
			},
			$html
		);

		$html = (string) preg_replace_callback(
			'~<div data-type="gdoc"([^>]*)></div>~i',
			static function ( array $m ): string {
				$raw_url = html_entity_decode( (string) self::attr( $m[1], 'data-url' ), ENT_QUOTES, 'UTF-8' );
				$parsed  = self::parse_google_url( $raw_url );
				if ( null === $parsed ) {
					return '';
				}
				$title = html_entity_decode( (string) self::attr( $m[1], 'data-title' ), ENT_QUOTES, 'UTF-8' );
				$meta  = self::google_kind_meta( $parsed['kind'] );
				$label = '' !== trim( $title ) ? $title : $meta['label'];
				return '<div class="gembed" data-type="gdoc" data-kind="' . esc_attr( $parsed['kind'] ) . '" data-url="' . esc_attr( $parsed['url'] ) . '" data-embed="' . esc_attr( $parsed['embed_preview'] ) . '" data-title="' . esc_attr( $title ) . '">'
					. '<div class="gembed__bar">'
					. '<span class="gembed__badge"><svg class="icon icon--sm" aria-hidden="true" focusable="false"><use href="#i-' . esc_attr( $meta['icon'] ) . '"/></svg><span>' . esc_html( $meta['label'] ) . '</span></span>'
					. ( '' !== trim( $title ) ? '<span class="gembed__title">' . esc_html( $title ) . '</span>' : '' )
					. '<a class="gembed__open" href="' . esc_attr( $parsed['url'] ) . '" target="_blank" rel="noopener noreferrer" aria-label="Открыть ' . esc_attr( $label ) . ' в Google"><span>Открыть в Google</span><svg class="icon icon--sm" aria-hidden="true" focusable="false"><use href="#i-arrow-up-right"/></svg></a>'
					. '</div>'
					. '<div class="gembed__stage" data-gembed-stage></div>'
					. '</div>';
			},
			$html
		);

		$html = (string) preg_replace_callback(
			'~<a href="(https?://[^"]*)">~',
			static fn( array $m ): string => '<a href="' . $m[1] . '" target="_blank" rel="noopener noreferrer">',
			$html
		);

		return (string) preg_replace( '~<img src=~', '<img loading="lazy" src=', $html );
	}

	/**
	 * Начало заметки для всплывающего окна списка: тот же вид, что в заметке, но не длиннее $max знаков текста.
	 * Открытые теги закрываются, у обрезанного текста стоит многоточие; кнопки «Копировать» убираются.
	 *
	 * @param string $html Очищенный HTML из базы.
	 * @param int    $max  Предел знаков текста; картинка считается за 80.
	 */
	public static function preview( string $html, int $max ): string {
		$void  = array( 'br', 'hr', 'img', 'wbr', 'input' );
		$out   = '';
		$len   = 0;
		$stack = array();
		$cut   = false;
		preg_match_all( '~<!--.*?-->|<[^>]*>|[^<]+~s', $html, $m );
		foreach ( $m[0] as $tok ) {
			if ( '<' !== $tok[0] ) {
				$text = html_entity_decode( $tok, ENT_QUOTES, 'UTF-8' );
				if ( '' === trim( $text ) ) {
					$out .= $tok;
					continue;
				}
				$n = mb_strlen( $text, 'UTF-8' );
				if ( $len + $n > $max ) {
					$out .= esc_html( rtrim( mb_substr( $text, 0, $max - $len, 'UTF-8' ) ) );
					$cut  = true;
					break;
				}
				$out .= $tok;
				$len += $n;
				continue;
			}
			if ( preg_match( '~^</\s*([a-z0-9]+)~i', $tok, $t ) ) {
				array_pop( $stack );
				$out .= $tok;
				continue;
			}
			if ( ! preg_match( '~^<([a-z0-9]+)~i', $tok, $t ) ) {
				continue;
			}
			$name = strtolower( $t[1] );
			if ( 'img' === $name ) {
				if ( $len > 0 && $len + 80 > $max ) {
					$cut = true;
					break;
				}
				$len += 80;
			}
			if ( ! in_array( $name, $void, true ) && '/>' !== substr( $tok, -2 ) ) {
				$stack[] = $name;
			}
			$out .= $tok;
		}
		if ( $cut ) {
			$out .= '…';
		}
		while ( $stack ) {
			$out .= '</' . array_pop( $stack ) . '>';
		}
		$out = self::render( $out );
		return (string) preg_replace( '~<button class="prompt__copy".*?</button>~s', '', $out );
	}
}
