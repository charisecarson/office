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

	private const FILE_SRC = '~^/file/(\d+)-([0-9a-f]{32})/[^"\s<>]*$~';

	/**
	 * Белый список для wp_kses.
	 *
	 * @return array<string,array<string,bool>>
	 */
	private static function allowed(): array {
		$span = array(
			'colspan' => true,
			'rowspan' => true,
		);
		return array(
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
			'ul'         => array(),
			'ol'         => array(),
			'li'         => array(),
			'blockquote' => array(),
			'hr'         => array(),
			'a'          => array( 'href' => true ),
			'img'        => array(
				'src' => true,
				'alt' => true,
			),
			'table'      => array(),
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
			),
		);
	}

	/**
	 * Очищенный HTML для хранения.
	 *
	 * @param string $html Что прислал клиент.
	 */
	public static function clean( string $html ): string {
		$html = wp_check_invalid_utf8( $html );
		$html = (string) preg_replace( '/[\x00-\x08\x0B\x0C\x0E-\x1F]/', '', $html );
		$html = wp_kses( $html, self::allowed(), array( 'http', 'https', 'mailto', 'tel' ) );

		$html = (string) preg_replace_callback( '~<div\b([^>]*)>~i', array( self::class, 'clean_div' ), $html );
		$html = (string) preg_replace_callback( '~<img\b([^>]*)>~i', array( self::class, 'clean_img' ), $html );

		return trim( $html );
	}

	/**
	 * Блок div: остаются только известные data-type, у промта ещё заголовок.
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
		if ( preg_match( '~<(img|hr|table)\b~i', $html ) ) {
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
		$html = (string) preg_replace( '~<table>~', '<div class="table-wrap"><table>', $html );
		$html = (string) preg_replace( '~</table>~', '</table></div>', $html );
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
			'~<a href="(https?://[^"]*)">~',
			static fn( array $m ): string => '<a href="' . $m[1] . '" target="_blank" rel="noopener noreferrer">',
			$html
		);

		return (string) preg_replace( '~<img src=~', '<img loading="lazy" src=', $html );
	}
}
