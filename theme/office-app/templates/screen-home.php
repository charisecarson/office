<?php
/**
 * Главная владелицы: ряд статистики («Сегодня», «Загрузка дня», «Просрочено» или «Всё по плану»),
 * приветствие, «На сегодня» (ось времени, параллельные дела колонками) и «Проекты» (группы по статусам). Справа «Заметки», «Просрочено» (только если есть) и «Чек-листы в работе».
 * Карточки статистики, таймлайн и список «Просрочено» рисует today.js по данным дня (`#office-today`).
 *
 * @package Office\App
 */

defined( 'ABSPATH' ) || exit;

$office_user    = get_current_user_id();
$office_pgroups = office_home_project_groups();
$office_active  = Office\Core\Checklists::active( $office_user );
// Просрочено (прежнее «Не сделано»): блоки без отметки за прошедшие дни и прошедшие сроки; скрипт обновляет число.
$office_day  = office_today_data();
$office_late = $office_day ? (int) $office_day['missed']['blocks'] + (int) $office_day['missed']['due'] : 0;
?>
<main class="main" id="main" data-home>
	<?php office_mbar( true ); ?>

	<div class="stats stats--home" id="stats" role="group" aria-label="Статистика">
		<section class="pc" aria-label="Сегодня"><h2 class="pc__l">Сегодня</h2><div class="pc__row" data-home-ring></div></section>
		<section class="pc pc--load" aria-label="Загрузка дня"><h2 class="pc__l">Загрузка дня</h2><div class="load" data-home-load></div></section>
		<a class="pc pc--late" href="#miss" data-home-miss-card<?php echo $office_late ? '' : ' hidden'; ?>>
			<span class="calm"><span class="calm__i"><?php echo office_icon( 'clock' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></span><span><span class="calm__t">Просрочено</span><span class="calm__s" data-home-miss-s><?php echo esc_html( office_count( $office_late, 'задача', 'задачи', 'задач' ) ); ?></span></span></span>
			<span class="rlink">Показать список<?php echo office_icon( 'arrow' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></span>
		</a>
		<div class="pc pc--ok" data-home-ok-card<?php echo $office_late ? ' hidden' : ''; ?>>
			<span class="calm"><span class="calm__i"><?php echo office_icon( 'check-circle' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></span><span><span class="calm__t">Всё по плану</span><span class="calm__s">Хвостов нет</span></span></span>
		</div>
	</div>

	<header class="top2">
		<div class="top2__t"><h1 class="page-title" id="greet"><?php echo esc_html( office_greeting() ); ?></h1></div>
		<div class="top2__a">
			<button class="btn btn--ink" type="button" data-quick-open><?php echo office_icon( 'plus' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Добавить задачу</button>
			<button class="tgl" type="button" data-stats-toggle aria-expanded="true" aria-controls="stats"><?php echo office_icon( 'chart' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?><span>Скрыть статистику</span></button>
			<?php
			$office_open = office_app_side_open();
			printf(
				'<button class="icon-btn top2__side" type="button" aria-pressed="%1$s" aria-expanded="%1$s" aria-controls="rcol" aria-label="Правая колонка" title="Правая колонка" data-side-toggle data-side-label="Правая колонка">%2$s</button>',
				$office_open ? 'true' : 'false',
				office_icon( 'panel-right' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
			);
			?>
		</div>
	</header>

	<div class="duo">
		<section class="hcard hcard--td" aria-labelledby="td-t">
			<div class="hcard__h"><h2 id="td-t">На сегодня</h2><span data-home-td-n></span><a class="sbtn hcard__btn hcard__cal" href="<?php echo esc_url( home_url( '/calendar/' ) ); ?>"><?php echo office_icon( 'calendar', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Открыть календарь</a></div>
			<div class="htl" data-home-td-list></div>
		</section>
		<section class="hcard hcard--pj" aria-labelledby="pr-t" data-home-projects>
			<div class="hcard__h"><h2 id="pr-t">Проекты</h2><a class="sbtn hcard__btn" href="<?php echo esc_url( home_url( '/projects/' ) ); ?>"><?php echo office_icon( 'projects', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Все проекты</a></div>
			<?php if ( ! $office_pgroups ) : ?>
				<p class="hcard__e">Пока нет проектов в работе, в очереди или на паузе. Все проекты — по кнопке «Все проекты».</p>
			<?php endif; ?>
			<?php foreach ( $office_pgroups as $office_status => $office_list ) : ?>
				<?php $office_gopen = in_array( $office_status, array( 'deadline', 'in_progress' ), true ); ?>
				<div class="hgrp" data-status="<?php echo esc_attr( $office_status ); ?>" data-group>
					<button class="hgrp__h" type="button" aria-expanded="<?php echo $office_gopen ? 'true' : 'false'; ?>" aria-controls="hg-<?php echo esc_attr( $office_status ); ?>" data-group-toggle><?php echo esc_html( OFFICE_APP_STATUSES[ $office_status ] ); ?><?php echo office_icon( 'chev-down', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
					<ul class="hgrp__l" id="hg-<?php echo esc_attr( $office_status ); ?>"<?php echo $office_gopen ? '' : ' hidden'; ?>>
						<?php
						foreach ( $office_list as $office_p ) {
							office_project_home_item( $office_p );
						}
						?>
					</ul>
				</div>
			<?php endforeach; ?>
		</section>
	</div>
	<?php office_general_list_slot( 'phone' ); ?>
</main>

<?php office_rcol_start( 'Заметки, просрочено и чек-листы в работе' ); ?>
		<?php office_general_list_slot( 'rcol' ); ?>
		<section class="block block--col" aria-labelledby="ms-t" id="miss" data-home-miss-block<?php echo $office_late ? '' : ' hidden'; ?>>
			<div class="block__head"><h2 class="section-title" id="ms-t">Просрочено</h2><span class="cnt cnt--red" data-home-miss-count><?php echo $office_late ? (int) $office_late : ''; ?></span></div>
			<div class="rb__list" data-home-miss-list></div>
		</section>
		<section class="block block--col" aria-labelledby="work-title">
			<div class="block__head">
				<h2 class="section-title" id="work-title">Чек-листы в работе</h2>
			</div>
			<?php if ( ! $office_active ) : ?>
				<p class="block-empty">Здесь появятся чек-листы задач со статусом «В работе» или «Дедлайн».</p>
			<?php endif; ?>
			<div data-column-checklists>
				<?php foreach ( $office_active as $office_a ) : ?>
					<div class="nav-group">
						<h3 class="nav-group__name"><a href="<?php echo esc_url( $office_a['project']['url'] ); ?>"><?php echo esc_html( $office_a['project']['title'] ); ?></a></h3>
						<ul>
							<?php
							foreach ( $office_a['tasks'] as $office_t ) {
								office_column_task( $office_t );
							}
							?>
						</ul>
					</div>
				<?php endforeach; ?>
			</div>
		</section>
<?php office_rcol_end( true ); ?>

<dialog class="dialog quick" id="quick-dialog" aria-labelledby="quick-h">
	<form class="quick__form" data-quick-form novalidate>
		<div class="quick__t"><h2 class="quick__h" id="quick-h">Добавить задачу</h2><button class="icon-btn" type="button" data-quick-close aria-label="Закрыть" title="Закрыть"><?php echo office_icon( 'x' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button></div>
		<div class="quick__where">
			<label class="quick__sel"><span class="sr">Проект</span><?php echo office_icon( 'projects', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
				<select name="project" data-quick-project aria-label="Проект">
					<option value="">Без проекта</option>
					<?php foreach ( office_projects_overview() as $office_entry ) : ?>
						<optgroup label="<?php echo esc_attr( $office_entry['group']['name'] ); ?>">
							<?php foreach ( $office_entry['projects'] as $office_p ) : ?>
								<option value="<?php echo (int) $office_p['id']; ?>"><?php echo esc_html( $office_p['title'] ); ?></option>
							<?php endforeach; ?>
						</optgroup>
					<?php endforeach; ?>
				</select>
			</label>
			<label class="quick__sel" data-quick-dir-box hidden><span class="sr">Направление</span><?php echo office_icon( 'list-tree', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
				<select name="direction" data-quick-dir aria-label="Направление"></select>
			</label>
		</div>
		<label class="quick__f"><?php echo office_icon( 'plus' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?><input name="title" maxlength="255" placeholder="Что нужно сделать?" autocomplete="off" aria-label="Что нужно сделать" required><kbd>Enter</kbd></label>
		<div class="chips" role="group" aria-label="Когда" data-quick-when>
			<button class="chip" type="button" data-when="today" aria-pressed="true">На сегодня</button>
			<button class="chip" type="button" data-when="tomorrow" aria-pressed="false">На завтра</button>
			<button class="chip" type="button" data-when="none" aria-pressed="false">Без даты</button>
			<button class="chip" type="button" data-when="date" aria-pressed="false" aria-controls="quick-dt"><?php echo office_icon( 'calendar', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Дата и время</button>
		</div>
		<div class="quick__dt" id="quick-dt" hidden>
			<label class="field"><span class="field__label">Дата</span><input class="input" type="date" name="day" min="<?php echo esc_attr( wp_date( 'Y-m-d' ) ); ?>"></label>
			<label class="field"><span class="field__label">Время (необязательно)</span><input class="input" type="time" name="time"></label>
		</div>
		<div class="chips" role="group" aria-label="Важность" data-quick-flag>
			<button class="chip" type="button" data-flag="important" aria-pressed="false">Важное</button>
			<button class="chip" type="button" data-flag="urgent" aria-pressed="false">Важное и срочное</button>
		</div>
		<p class="form-msg" role="alert" hidden data-form-msg></p>
		<button class="btn btn--ink quick__go" type="submit"><?php echo office_icon( 'plus' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Добавить</button>
	</form>
</dialog>
