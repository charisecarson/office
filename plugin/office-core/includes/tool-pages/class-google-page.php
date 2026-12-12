<?php
/**
 * Страница «Из Google»: встроенный Google Документ, Таблица или Презентация во всю рабочую область вкладки.
 *
 * @package Office\Core
 */

namespace Office\Core\Tool_Pages;

use Office\Core\Db;
use Office\Core\Sanitizer;
use Office\Core\Text;
use Office\Core\Tool_Page;
use Office\Core\Tools;

defined( 'ABSPATH' ) || exit;

/**
 * Поля в tool_values:
 *   cfg.tab   — название вкладки (до 30 знаков);
 *   cfg.title — заголовок страницы (до 120 знаков);
 *   cfg.icon  — значок из Tools::ICONS;
 *   cfg.url   — проверенная ссылка docs.google.com (document, spreadsheets, presentation);
 *   cfg.mode  — режим показа: preview (по умолчанию) или edit.
 */
class Google_Page extends Tool_Page {

	public const VALUE_MAX = 2000;
	public const MODES     = array( 'preview', 'edit' );

	private string $custom_key = '';

	public function __construct( string $key = '' ) {
		$this->custom_key = $key;
	}

	public function key(): string {
		return '' !== $this->custom_key ? $this->custom_key : 'google';
	}

	public function title(): string {
		return 'Google Документ';
	}

	public function note(): string {
		return 'Встроенный документ, таблица или презентация Google во всю область вкладки.';
	}

	public function icon(): string {
		return 'doc';
	}

	public function valid_key( string $key ): bool {
		return in_array( $key, array( 'cfg.tab', 'cfg.title', 'cfg.icon', 'cfg.url', 'cfg.mode' ), true );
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
		if ( 'cfg.mode' === $key ) {
			return in_array( $value, self::MODES, true ) ? $value : 'preview';
		}
		if ( 'cfg.url' === $key ) {
			$trimmed = trim( Tools::plain( $value ) );
			if ( '' === $trimmed ) {
				return '';
			}
			$parsed = Sanitizer::parse_google_url( $trimmed );
			if ( null === $parsed ) {
				return Db::bad( 'office_tool_url', 'Нужна ссылка на Google Документ, Таблицу или Презентацию (docs.google.com).' );
			}
			return $parsed['url'];
		}
		return parent::clean_value( $key, $value );
	}
}
