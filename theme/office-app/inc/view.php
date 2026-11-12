<?php
/**
 * Помощники вывода.
 *
 * @package Office\App
 */

defined( 'ABSPATH' ) || exit;

const OFFICE_APP_STATUSES = array(
	'none'        => 'Без статуса',
	'in_progress' => 'В работе',
	'paused'      => 'Пауза',
	'done'        => 'Готово',
);

/**
 * Подключает шаблон из templates/ с аргументами.
 *
 * @param string              $name Имя без расширения.
 * @param array<string,mixed> $args Аргументы ($args в шаблоне).
 */
function office_view( string $name, array $args = array() ): void {
	load_template( OFFICE_APP_DIR . '/templates/' . $name . '.php', false, $args );
}

/**
 * Иконка из спрайта.
 *
 * @param string $name  Имя без префикса i-.
 * @param string $classes Дополнительные классы.
 */
function office_icon( string $name, string $classes = '' ): string {
	return sprintf(
		'<svg class="icon%s" aria-hidden="true" focusable="false"><use href="#i-%s"/></svg>',
		$classes ? ' ' . esc_attr( $classes ) : '',
		esc_attr( $name )
	);
}

/**
 * Форма слова по числу: 1 проект, 2 проекта, 5 проектов.
 *
 * @param int    $n    Число.
 * @param string $one  Форма для 1.
 * @param string $few  Форма для 2–4.
 * @param string $many Форма для 5–20.
 */
function office_plural( int $n, string $one, string $few, string $many ): string {
	$n10  = $n % 10;
	$n100 = $n % 100;
	if ( 1 === $n10 && 11 !== $n100 ) {
		return $one;
	}
	if ( $n10 >= 2 && $n10 <= 4 && ( $n100 < 10 || $n100 >= 20 ) ) {
		return $few;
	}
	return $many;
}

/**
 * Число со словом.
 *
 * @param int    $n    Число.
 * @param string $one  Форма для 1.
 * @param string $few  Форма для 2–4.
 * @param string $many Форма для 5–20.
 */
function office_count( int $n, string $one, string $few, string $many ): string {
	return $n . ' ' . office_plural( $n, $one, $few, $many );
}

/**
 * Время изменения в часовом поясе сайта: «сегодня в 10:42», «вчера в 18:20», «28 октября», «3 марта 2025».
 *
 * @param string|null $iso Время в UTC (ISO 8601).
 */
function office_when( ?string $iso ): string {
	if ( ! $iso ) {
		return '';
	}
	try {
		$tz   = wp_timezone();
		$time = ( new DateTimeImmutable( $iso ) )->setTimezone( $tz );
		$now  = new DateTimeImmutable( 'now', $tz );
	} catch ( Exception $e ) {
		return '';
	}

	$months = array( 'января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря' );
	$day    = $time->format( 'Y-m-d' );

	if ( $day === $now->format( 'Y-m-d' ) ) {
		return 'сегодня в ' . $time->format( 'H:i' );
	}
	if ( $day === $now->modify( '-1 day' )->format( 'Y-m-d' ) ) {
		return 'вчера в ' . $time->format( 'H:i' );
	}
	$label = $time->format( 'j' ) . ' ' . $months[ (int) $time->format( 'n' ) - 1 ];
	return $time->format( 'Y' ) === $now->format( 'Y' ) ? $label : $label . ' ' . $time->format( 'Y' );
}

/**
 * Группы с активными проектами текущего пользователя. Один запрос на страницу.
 *
 * @return list<array{group:array<string,mixed>,projects:list<array<string,mixed>>}>
 */
function office_grouped_projects(): array {
	static $cache = null;
	if ( null !== $cache ) {
		return $cache;
	}

	$by_group = array();
	foreach ( Office\Core\Projects::visible( get_current_user_id() ) as $project ) {
		$by_group[ (int) $project['group_id'] ][] = $project;
	}

	$cache = array();
	foreach ( Office\Core\Groups::all() as $group ) {
		if ( ! empty( $by_group[ $group['id'] ] ) ) {
			$cache[] = array(
				'group'    => $group,
				'projects' => $by_group[ $group['id'] ],
			);
		}
	}
	return $cache;
}

/**
 * Кнопка меню для телефона: открывает разделы и список проектов.
 */
function office_nav_toggle(): string {
	return '<button class="icon-btn nav-toggle" type="button" aria-label="Меню" aria-expanded="false" aria-controls="nav-panel" data-nav-toggle>'
		. office_icon( 'menu' ) . '</button>';
}
