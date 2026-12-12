<?php
/**
 * Страница «Из кода страницы»: произвольный HTML + CSS + JS в изолированной песочнице с опциональным хранением состояния в БД.
 *
 * @package Office\Core
 */

namespace Office\Core\Tool_Pages;

use Office\Core\Db;
use Office\Core\Text;
use Office\Core\Tool_Page;

defined( 'ABSPATH' ) || exit;

/**
 * Поля в tool_values:
 *   cfg.tab      — название вкладки (до 30 знаков);
 *   cfg.title    — заголовок страницы (до 120 знаков);
 *   cfg.icon     — значок из Tools::ICONS;
 *   cfg.persist  — '1' (сохранять состояние в БД) или '0' (по умолчанию);
 *   cfg.filename — имя загруженного .html-файла (до 120 знаков);
 *   page.html    — полный исходный код HTML + CSS + JS (до 3 145 728 знаков ≈ 3 МБ);
 *   page.state   — JSON-состояние виджета (до 1 048 576 знаков ≈ 1 МБ).
 */
class Html_Page extends Tool_Page {

	/**
	 * Предел исходного HTML-кода: 3 МБ (3 145 728 знаков). В MySQL столбец value — mediumtext (до 16 МБ).
	 */
	public const VALUE_MAX = 3145728;

	/**
	 * Предел JSON-состояния страницы: 1 МБ.
	 */
	public const STATE_MAX = 1048576;

	/**
	 * Суммарный предел значений страницы (код + состояние + настройки).
	 */
	public const PAGE_CHARS_MAX = 4500000;

	private string $custom_key = '';

	public function __construct( string $key = '' ) {
		$this->custom_key = $key;
	}

	public function key(): string {
		return '' !== $this->custom_key ? $this->custom_key : 'html';
	}

	public function title(): string {
		return 'Своя страница';
	}

	public function note(): string {
		return 'HTML + CSS + JS страница в изолированной песочнице с опциональным сохранением состояния.';
	}

	public function icon(): string {
		return 'code';
	}

	public function page_chars(): int {
		return self::PAGE_CHARS_MAX;
	}

	public function import_max(): int {
		return self::PAGE_CHARS_MAX;
	}

	public function valid_key( string $key ): bool {
		return in_array( $key, array( 'cfg.tab', 'cfg.title', 'cfg.icon', 'cfg.persist', 'cfg.filename', 'page.html', 'page.state' ), true );
	}

	public function clean_value( string $key, string $value ) {
		if ( 'cfg.icon' === $key ) {
			return '' === $value ? '' : $this->clean_icon( $value );
		}
		if ( 'cfg.tab' === $key ) {
			$clean = Text::line( $value );
			if ( Text::length( $clean ) > 30 ) {
				return Db::bad( 'office_tool_value_long', 'Название вкладки: не длиннее 30 знаков.' );
			}
			return $clean;
		}
		if ( 'cfg.title' === $key ) {
			$clean = Text::line( $value );
			if ( Text::length( $clean ) > 120 ) {
				return Db::bad( 'office_tool_value_long', 'Название страницы: не длиннее 120 знаков.' );
			}
			return $clean;
		}
		if ( 'cfg.filename' === $key ) {
			$clean = Text::line( $value );
			return mb_substr( $clean, 0, 120, 'UTF-8' );
		}
		if ( 'cfg.persist' === $key ) {
			return '1' === $value ? '1' : '0';
		}
		if ( 'page.html' === $key ) {
			$html = str_replace( "\r\n", "\n", wp_check_invalid_utf8( $value ) );
			if ( Text::length( $html ) > self::VALUE_MAX ) {
				return Db::bad( 'office_tool_value_long', 'Код страницы слишком большой: не больше 3 МБ.' );
			}
			return $html;
		}
		if ( 'page.state' === $key ) {
			$raw = trim( wp_check_invalid_utf8( $value ) );
			if ( '' === $raw ) {
				return '';
			}
			if ( Text::length( $raw ) > self::STATE_MAX ) {
				return Db::bad( 'office_tool_value_long', 'Состояние страницы слишком большое: не больше 1 МБ.' );
			}
			json_decode( $raw );
			if ( JSON_ERROR_NONE !== json_last_error() ) {
				return Db::bad( 'office_tool_value', 'Состояние страницы должно быть корректным JSON.' );
			}
			return $raw;
		}
		return parent::clean_value( $key, $value );
	}
}
