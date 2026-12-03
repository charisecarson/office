<?php
/**
 * Блок «Сегодня» в правой колонке и данные дня для напоминаний (шаг 9.3; ТЗ, 11.4).
 *
 * @package Office\App
 */

defined( 'ABSPATH' ) || exit;

/**
 * Сегодняшний день владелицы: один расчёт на страницу. Клиенту календарь закрыт — null.
 *
 * @return array<string,mixed>|null
 */
function office_today_data(): ?array {
	static $data = false;
	if ( false === $data ) {
		$data = office_can_manage() ? Office\Core\Calendar::today_data( get_current_user_id() ) : null;
	}
	return $data;
}

/**
 * Данные дня для скриптов: по ним страница рисует «Сегодня» и показывает напоминания, первый запрос к REST не нужен.
 */
function office_today_json(): void {
	$data = office_today_data();
	if ( null === $data ) {
		return;
	}
	printf(
		'<script type="application/json" id="office-today">%s</script>' . "\n",
		wp_json_encode( $data, JSON_HEX_TAG | JSON_HEX_AMP | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- JSON с JSON_HEX_TAG.
	);
}

/**
 * Каркас блока «Сегодня»: содержимое рисует скрипт (today.js). Экран выключен в настройках или страница клиента —
 * блока нет.
 *
 * @param string $screen Экран из настроек: home, projects («Все проекты»), project, task, board (канбан, информация и страницы-инструменты).
 */
function office_today_block( string $screen ): void {
	if ( null === office_today_data() || empty( Office\Core\Settings::calendar()['today_screens'][ $screen ] ) ) {
		return;
	}
	?>
	<section class="block block--col today" data-today-block aria-labelledby="today-title">
		<div class="block__head">
			<h2 class="section-title" id="today-title">Сегодня <span class="today__date" data-today-date></span></h2>
			<span class="block__meta" data-today-load></span>
		</div>
		<div data-today-body></div>
	</section>
	<?php
}
