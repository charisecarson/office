<?php
/**
 * Календарь владелицы по макету `calendar.*`: шапка (период, «Раньше / Сегодня / Позже», вид «День / 3 дня / Неделя / Месяц»,
 * «Определить приоритеты», «Запланировать»), статистика недели, фильтры категорий и «Только важное и срочное», неделя или день
 * с сеткой по часам, месяц; правая колонка «Не сделано» и «Не распределено». Содержимое рисует calendar.js по REST
 * (`/calendar`, `/calendar/pool`), в разметке — каркас и справочные данные (категории, проекты для фильтра).
 *
 * @package Office\App
 */

defined( 'ABSPATH' ) || exit;

$office_cats     = array_map(
	static fn( array $c ) => array(
		'id'   => $c['id'],
		'name' => $c['name'],
	),
	Office\Core\Categories::all()
);
$office_projects = array();
foreach ( Office\Core\Projects::visible( get_current_user_id() ) as $office_p ) {
	if ( ! $office_p['calendar_off'] ) {
		$office_projects[] = array(
			'id'    => $office_p['id'],
			'title' => $office_p['title'],
		);
	}
}
// Окно «Добавить дело»: у проекта в списке стоит число направлений.
$office_dirs = Office\Core\Projects::direction_counts( array_column( $office_projects, 'id' ) );
foreach ( $office_projects as $office_i => $office_p ) {
	$office_projects[ $office_i ]['dirs'] = $office_dirs[ $office_p['id'] ] ?? 0;
}
$office_data = array(
	'categories' => $office_cats,
	'projects'   => $office_projects,
);
?>
<script type="application/json" id="cal-data"><?php echo wp_json_encode( $office_data, JSON_HEX_TAG | JSON_HEX_AMP | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- JSON с JSON_HEX_TAG. ?></script>
<main class="main cal" id="main" data-cal>
	<?php office_mbar(); ?>
	<header class="top">
		<div class="top__lead">
			<h1 class="period" id="cal-period">Календарь</h1>
			<div class="seg cal-views" role="group" aria-label="Вид">
				<button type="button" data-cal-view="day" aria-pressed="false">День</button>
				<button type="button" data-cal-view="three" aria-pressed="false">3 дня</button>
				<button type="button" data-cal-view="week" aria-pressed="true">Неделя</button>
				<button type="button" data-cal-view="month" aria-pressed="false">Месяц</button>
			</div>
		</div>
		<div class="pnav seg" role="group" aria-label="Период">
			<button class="pnav__arrow" type="button" data-cal-prev aria-label="Раньше" title="Раньше"><?php echo office_icon( 'chev-left' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
			<button class="pnav__today" type="button" data-cal-today>Сегодня</button>
			<button class="pnav__arrow" type="button" data-cal-next aria-label="Позже" title="Позже"><?php echo office_icon( 'chev-right' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
		</div>
		<div class="top__acts">
			<button class="btn btn--line" type="button" data-cal-wizard aria-haspopup="dialog"><?php echo office_icon( 'sort' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Определить приоритеты</button>
			<button class="btn btn--ink" type="button" data-cal-side-toggle aria-pressed="false" aria-expanded="false" aria-controls="cal-side" aria-label="Запланировать: не распределено и не сделано" title="Показать или скрыть правую колонку"><?php echo office_icon( 'panel-right' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?><span>Запланировать</span><span class="cnt" data-cal-pool-n>0</span></button>
		</div>
	</header>

	<section class="pulse" id="cal-load" aria-label="Статистика недели"></section>

	<div class="bar2">
		<div class="week-filter chips" role="group" aria-label="Фильтры дел" data-cal-cats>
			<button class="chip" type="button" data-category="all" aria-pressed="true">Всё</button>
			<?php foreach ( $office_cats as $office_c ) : ?>
				<button class="chip" type="button" data-category="<?php echo (int) $office_c['id']; ?>" aria-pressed="false"><?php echo esc_html( $office_c['name'] ); ?></button>
			<?php endforeach; ?>
			<button class="chip chip--imp" type="button" data-cal-imp aria-pressed="false">Только важное и срочное</button>
		</div>
		<div class="bar2__end">
			<div class="seg cal-orient" role="group" aria-label="Направление дня" data-cal-orient hidden>
				<button type="button" data-cal-dir="v" aria-pressed="true">Вертикально</button>
				<button type="button" data-cal-dir="h" aria-pressed="false">Горизонтально</button>
			</div>
			<button class="btn btn--quiet" type="button" data-cal-load-toggle aria-controls="cal-load"><?php echo office_icon( 'chart' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?><span>Скрыть статистику</span></button>
		</div>
	</div>

	<p class="cal-empty" data-cal-empty role="status" hidden></p>

	<div class="strip" id="cal-strip" role="group" aria-label="Перейти к дню"></div>
	<div class="week-wrap" id="cal-week-wrap">
		<div class="week" id="cal-week" aria-label="Календарь на неделю" aria-busy="true"></div>
	</div>
	<div class="month-wrap" id="cal-month-wrap" hidden><div class="month" id="cal-month"></div></div>
</main>

<aside class="cside" id="cal-side" aria-label="Заметки, не сделано и не распределено" inert><div class="cside__in"><?php office_general_list_slot( 'cal' ); ?><div data-cal-side></div></div></aside>

<div class="cpeek" id="cal-peek" hidden role="dialog" aria-label="Дело"></div>
<div class="cmenu" id="cal-menu" hidden></div>

<dialog class="cstats" id="cal-stats" aria-labelledby="cal-st-title">
	<div class="st__h">
		<h2 id="cal-st-title">Статистика недели</h2>
		<button class="ibtn" type="button" data-cal-st-copy aria-label="Скопировать как текст" title="Скопировать как текст"><?php echo office_icon( 'doc' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
		<button class="ibtn" type="button" data-cal-st-close aria-label="Закрыть" title="Закрыть"><?php echo office_icon( 'x' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
	</div>
	<div class="st__body" data-cal-st-body></div>
</dialog>
