<?php
/**
 * Тестовая страница-пустышка: образец подключения страницы-инструмента. Только при OFFICE_DEV_TOOLS.
 *
 * @package Office\Core
 */

namespace Office\Core\Tool_Pages;

use Office\Core\Db;
use Office\Core\Tool_Page;
use Office\Core\Tools;

defined( 'ABSPATH' ) || exit;

/**
 * Строки приходят импортом: «- row.<id>.title: Название». У строки отметка row.<id>.done ('1' или пусто) и заметка row.<id>.note,
 * они правятся на экране. Формат выгрузки и импорта — общий по умолчанию («- ключ: значение»).
 */
final class Dev_Sample extends Tool_Page {

	/**
	 * Ключ страницы.
	 */
	public function key(): string {
		return 'dev-sample';
	}

	/**
	 * Название вкладки.
	 */
	public function title(): string {
		return 'Пустышка';
	}

	/**
	 * Пояснение в настройках.
	 */
	public function note(): string {
		return 'Тестовая страница разработки';
	}

	/**
	 * Значок.
	 */
	public function icon(): string {
		return 'checks';
	}

	/**
	 * Ключи: row.<id>.title, row.<id>.done, row.<id>.note, row.<id>.link.
	 *
	 * @param string $key Ключ.
	 */
	public function valid_key( string $key ): bool {
		return 1 === preg_match( '/^row\.[a-z0-9-]{1,40}\.(title|done|note|link)$/D', $key );
	}

	/**
	 * Отметка — только '1' или пусто; название — одной строкой до 200 знаков; заметка — до 2000; ссылка — https, http или mailto.
	 *
	 * @param string $key   Ключ.
	 * @param string $value Значение.
	 * @return string|\WP_Error
	 */
	public function clean_value( string $key, string $value ) {
		if ( str_ends_with( $key, '.done' ) ) {
			return '' === $value || '1' === $value ? $value : Db::bad( 'office_tool_value', 'Отметка: «1» или пусто.' );
		}
		if ( str_ends_with( $key, '.link' ) ) {
			return $this->clean_url( $key, trim( $value ) );
		}
		if ( str_ends_with( $key, '.title' ) ) {
			$value = trim( (string) preg_replace( '/\s+/u', ' ', Tools::plain( $value ) ) );
			if ( '' === $value || mb_strlen( $value ) > 200 ) {
				return Db::bad( 'office_tool_value', 'Название строки: от 1 до 200 знаков.' );
			}
			return $value;
		}
		return parent::clean_value( $key, $value );
	}
}
