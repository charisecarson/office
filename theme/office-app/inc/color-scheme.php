<?php
/**
 * Тёмная тема: выбор хранится в куке устройства, без выбора действует настройка системы.
 *
 * @package Office\App
 */

defined( 'ABSPATH' ) || exit;

const OFFICE_APP_THEME_COOKIE = 'office_theme';
const OFFICE_APP_THEME_DARK   = '#151515';

/**
 * Выбранная тема: light, dark или пустая строка (по системе).
 */
function office_app_theme(): string {
	$value = isset( $_COOKIE[ OFFICE_APP_THEME_COOKIE ] ) ? sanitize_key( wp_unslash( (string) $_COOKIE[ OFFICE_APP_THEME_COOKIE ] ) ) : '';
	return in_array( $value, array( 'light', 'dark' ), true ) ? $value : '';
}

add_filter(
	'language_attributes',
	static function ( string $output ): string {
		$theme = office_app_theme();
		return $theme ? $output . ' data-theme="' . esc_attr( $theme ) . '"' : $output;
	}
);
