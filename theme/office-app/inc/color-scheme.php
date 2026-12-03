<?php
/**
 * Тема оформления: выбор хранится в куке устройства (light, dark, cold), без выбора действует настройка системы.
 * Состояние правой колонки экранов проекта и задачи — кука office_side (0 — свёрнута).
 *
 * @package Office\App
 */

defined( 'ABSPATH' ) || exit;

const OFFICE_APP_THEME_COOKIE = 'office_theme';
const OFFICE_APP_THEME_DARK   = '#242529';
const OFFICE_APP_THEME_COLD   = '#F3F4F6';
const OFFICE_APP_SIDE_COOKIE  = 'office_side';

/**
 * Выбранная тема: light, dark, cold или пустая строка (по системе).
 */
function office_app_theme(): string {
	$value = isset( $_COOKIE[ OFFICE_APP_THEME_COOKIE ] ) ? sanitize_key( wp_unslash( (string) $_COOKIE[ OFFICE_APP_THEME_COOKIE ] ) ) : '';
	return in_array( $value, array( 'light', 'dark', 'cold' ), true ) ? $value : '';
}

add_filter(
	'language_attributes',
	static function ( string $output ): string {
		$theme = office_app_theme();
		return $theme ? $output . ' data-theme="' . esc_attr( $theme ) . '"' : $output;
	}
);

/**
 * Цвет строки состояния телефона для выбранной темы.
 *
 * @param string $theme Тема: light, dark или cold.
 */
function office_app_theme_color( string $theme ): string {
	if ( 'dark' === $theme ) {
		return OFFICE_APP_THEME_DARK;
	}
	return 'cold' === $theme ? OFFICE_APP_THEME_COLD : OFFICE_APP_THEME_COLOR;
}

/**
 * Правая колонка экранов проекта и задачи открыта, пока кука не говорит обратное.
 */
function office_app_side_open(): bool {
	$value = isset( $_COOKIE[ OFFICE_APP_SIDE_COOKIE ] ) ? sanitize_key( wp_unslash( (string) $_COOKIE[ OFFICE_APP_SIDE_COOKIE ] ) ) : '';
	return '0' !== $value;
}
