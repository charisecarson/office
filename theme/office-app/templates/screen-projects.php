<?php
/**
 * «Все проекты»: путь с кнопкой «Свернуть колонку», заголовок, группы и фильтры (справа в строке фильтров — «Требует внимания»),
 * карточки или список, статистика внизу.
 * Фильтры, сортировку и вид применяет `projects.js` к готовой разметке; выбор помнит браузер.
 *
 * @package Office\App
 */

defined( 'ABSPATH' ) || exit;

$office_entries = office_projects_overview();
$office_flat    = office_projects_flat();
$office_groups  = Office\Core\Groups::all();
$office_active  = Office\Core\Checklists::active( get_current_user_id() );
$office_total   = count( $office_flat );

$office_by_color = array();
foreach ( $office_flat as $office_p ) {
	$office_by_color[ $office_p['color'] ] = ( $office_by_color[ $office_p['color'] ] ?? 0 ) + 1;
}

$office_late = array_filter( $office_flat, static fn( $p ) => $p['late'] > 0 && 'done' !== $p['color'] );
$office_new  = array_filter( $office_flat, static fn( $p ) => $p['unread'] > 0 );
$office_soon = array_filter( $office_flat, static fn( $p ) => null !== $p['left'] && $p['left'] <= 14 && 'done' !== $p['color'] );
$office_att  = array(
	'late' => array( 'Просрочено', 'clock', 'Просроченные задачи', (int) array_sum( array_column( $office_late, 'late' ) ) ),
	'soon' => array( 'Срок в ближайшие 2 недели', 'calendar', 'Проекты со сроком в ближайшие 2 недели', count( $office_soon ) ),
	'new'  => array( 'Новые сообщения', 'message', 'Непрочитанные комментарии', (int) array_sum( array_column( $office_new, 'unread' ) ) ),
);

$office_near = array_values( array_filter( $office_flat, static fn( $p ) => null !== $p['left'] && 'done' !== $p['color'] ) );
usort( $office_near, static fn( $a, $b ) => $a['left'] <=> $b['left'] );
$office_near = array_slice( $office_near, 0, 3 );

$office_left_text = static function ( int $left ): string {
	if ( $left < 0 ) {
		return 'просрочен на ' . office_count( -$left, 'день', 'дня', 'дней' );
	}
	return 0 === $left ? 'сегодня' : 'через ' . office_count( $left, 'день', 'дня', 'дней' );
};
?>
<main class="main" id="main" data-projects>
	<?php office_mbar( true ); ?>

	<div class="pathbar">
		<nav aria-label="Путь">
			<ol class="crumbs">
				<li><a href="<?php echo esc_url( home_url( '/' ) ); ?>">Главная</a></li>
			</ol>
		</nav>
		<?php office_path_actions(); ?>
	</div>

	<header class="ttl">
		<h1 class="page-title">Все проекты</h1>
		<div class="ttl__a"><button class="btn btn--ink" type="button" data-np-open><?php echo office_icon( 'plus' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Новый проект</button></div>
	</header>

	<div class="navg" role="group" aria-label="Группы и фильтры">
		<div class="navg__top">
			<div class="navg__t" role="group" aria-label="Группы" data-pj-groups>
				<button class="navg__a" type="button" data-g="all" aria-current="true">Все</button>
				<?php foreach ( $office_entries as $office_entry ) : ?>
					<button class="navg__a" type="button" data-g="<?php echo (int) $office_entry['group']['id']; ?>"><?php echo esc_html( $office_entry['group']['name'] ); ?></button>
				<?php endforeach; ?>
			</div>
			<div class="navg__s">
				<details class="menu menu--end" data-sort-menu>
					<summary class="chip" aria-label="Сортировка. Изменить"><?php echo office_icon( 'sort', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?><span data-sort-label>Сортировка</span><?php echo office_icon( 'chev-down', 'icon--sm icon--chev' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></summary>
					<div class="menu__list" role="menu" aria-label="Сортировка">
						<?php
						foreach ( array(
							'manual' => 'По умолчанию',
							'name'   => 'По названию',
							'due'    => 'По сроку',
							'ready'  => 'По готовности',
							'status' => 'По статусу',
						) as $office_k => $office_n ) :
							?>
							<button class="menu__item" type="button" role="menuitemradio" aria-checked="false" data-sort="<?php echo esc_attr( $office_k ); ?>"><?php echo esc_html( $office_n ); ?><?php echo office_icon( 'check', 'icon--current' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
						<?php endforeach; ?>
					</div>
				</details>
				<div class="seg" role="group" aria-label="Вид" data-pj-view>
					<button type="button" data-view="cards" aria-pressed="true"><?php echo office_icon( 'grid', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Карточки</button>
					<button type="button" data-view="list" aria-pressed="false"><?php echo office_icon( 'list', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Список</button>
				</div>
			</div>
		</div>
		<div class="navg__f">
			<div class="chips" role="group" aria-label="Статус" data-pj-status>
				<button class="chip" type="button" data-s="all" aria-pressed="true">Все</button>
				<?php foreach ( OFFICE_APP_STATUSES as $office_k => $office_n ) : ?>
					<button class="chip" type="button" data-s="<?php echo esc_attr( $office_k ); ?>" aria-pressed="false"><span class="st-dot" data-status="<?php echo esc_attr( $office_k ); ?>"></span><?php echo esc_html( $office_n ); ?></button>
				<?php endforeach; ?>
			</div>
			<div class="chips chips--att" id="att" role="group" aria-label="Требует внимания">
				<?php foreach ( $office_att as $office_key => $office_a ) : ?>
					<button class="chip chip--att chip--<?php echo esc_attr( $office_key ); ?>" type="button" data-att="<?php echo esc_attr( $office_key ); ?>" aria-pressed="false" aria-label="<?php echo esc_attr( $office_a[0] . ': ' . $office_a[3] ); ?>" title="<?php echo esc_attr( $office_a[0] . '. ' . $office_a[2] ); ?>"<?php echo 'new' === $office_key && 0 === $office_a[3] ? ' hidden' : ''; ?>>
						<?php echo office_icon( $office_a[1], 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
						<b><?php echo (int) $office_a[3]; ?></b>
					</button>
				<?php endforeach; ?>
			</div>
		</div>
	</div>

	<div class="pjs" id="pjs" data-view="cards" data-sort="manual" data-today="<?php echo esc_attr( Office\Core\Calendar::today() ); ?>">
		<?php if ( ! $office_entries ) : ?>
			<p class="empty">Проектов пока нет. Первый создаётся кнопкой «Новый проект» вверху.</p>
		<?php endif; ?>
		<?php foreach ( $office_entries as $office_entry ) : ?>
			<?php $office_gid = (int) $office_entry['group']['id']; ?>
			<section class="pjg" data-group="<?php echo (int) $office_gid; ?>" data-g="<?php echo (int) $office_gid; ?>" aria-label="<?php echo esc_attr( $office_entry['group']['name'] ); ?>">
				<?php
				$office_g_late = (int) array_sum( array_column( array_filter( $office_entry['projects'], static fn( $p ) => 'done' !== $p['color'] ), 'late' ) );
				$office_g_new  = (int) array_sum( array_column( $office_entry['projects'], 'unread' ) );
				?>
				<div class="pjg__hd">
					<h2 class="pjg__h"><button class="pjg__tg" type="button" aria-expanded="true" aria-controls="pg-<?php echo (int) $office_gid; ?>"><span><?php echo esc_html( $office_entry['group']['name'] ); ?></span><?php echo office_icon( 'chev-down', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button></h2>
					<span class="pjg__sg"><?php echo office_home_badge( 'late', $office_g_late ) . office_home_badge( 'new', $office_g_new ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></span>
					<span class="pjg__ln" aria-hidden="true"></span>
					<button class="pjg__add" type="button" data-np-open data-g="<?php echo (int) $office_gid; ?>" aria-label="<?php echo esc_attr( 'Создать проект в группе «' . $office_entry['group']['name'] . '»' ); ?>"><?php echo office_icon( 'plus', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Новый проект</button>
				</div>
				<ul class="pjg__l dcard__list" id="pg-<?php echo (int) $office_gid; ?>">
					<?php
					foreach ( $office_entry['projects'] as $office_p ) {
						office_project_item( $office_p );
					}
					?>
				</ul>
			</section>
		<?php endforeach; ?>
		<p class="empty" data-pj-empty hidden>Нет проектов по фильтру.</p>
	</div>

	<div class="stats stats--pj" role="group" aria-label="Статистика проектов">
		<section class="pc" aria-label="Проекты по статусам">
			<h2 class="pc__l">Проекты</h2>
			<div class="pc__row">
				<?php
				echo office_donut( // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
					office_status_segments( $office_by_color ),
					(string) $office_total
				);
				?>
				<ul class="lg">
					<?php foreach ( array( 'deadline', 'in_progress', 'queued', 'paused', 'none', 'done' ) as $office_k ) : ?>
						<li><span class="st-dot" data-status="<?php echo esc_attr( $office_k ); ?>"></span><?php echo esc_html( OFFICE_APP_STATUSES[ $office_k ] ); ?><b><?php echo (int) ( $office_by_color[ $office_k ] ?? 0 ); ?></b></li>
					<?php endforeach; ?>
				</ul>
			</div>
		</section>
		<section class="pc" aria-label="Ближайшие сроки">
			<h2 class="pc__l">Ближайшие сроки</h2>
			<?php if ( ! $office_near ) : ?>
				<p class="pc__s">У проектов нет сроков. Срок ставится в плашке проекта.</p>
			<?php else : ?>
				<ul class="near">
					<?php foreach ( $office_near as $office_p ) : ?>
						<li><span class="st-dot" data-status="<?php echo esc_attr( $office_p['color'] ); ?>"></span><span><a href="<?php echo esc_url( $office_p['url'] ); ?>"><?php echo esc_html( $office_p['title'] ); ?></a></span><b<?php echo $office_p['left'] < 0 ? ' class="is-late"' : ''; ?>><?php echo esc_html( $office_left_text( (int) $office_p['left'] ) ); ?></b><small><?php echo esc_html( office_short_date( $office_p['due'] ) ); ?></small></li>
					<?php endforeach; ?>
				</ul>
			<?php endif; ?>
		</section>
	</div>
</main>

<?php office_rcol_start( 'Сегодня, заметки и чек-листы задач в работе' ); ?>
		<?php office_today_block( 'projects' ); ?>
		<?php office_general_list_slot( 'rcol' ); ?>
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

<dialog class="dialog np" id="new-project" data-new-project aria-labelledby="np-t">
	<form novalidate>
		<div class="dlg">
			<h2 id="np-t">Новый проект</h2>
			<?php if ( $office_groups ) : ?>
				<label class="field"><span class="field__label">Название</span><input class="input" type="text" name="title" maxlength="255" required autocomplete="off" placeholder="Например, сайт клиники"></label>
				<fieldset class="field">
					<legend class="field__label">Группа</legend>
					<div class="picks">
						<?php foreach ( $office_groups as $office_i => $office_g ) : ?>
							<label class="chip chip--pick"><input class="sr" type="radio" name="group_id" value="<?php echo (int) $office_g['id']; ?>"<?php checked( 0, $office_i ); ?>><?php echo esc_html( $office_g['name'] ); ?></label>
						<?php endforeach; ?>
					</div>
				</fieldset>
				<p class="form-msg" role="alert" hidden data-form-msg></p>
			<?php else : ?>
				<p>Сначала добавь группу проектов в <a class="text-link" href="<?php echo esc_url( home_url( '/settings/' ) ); ?>">настройках</a>.</p>
			<?php endif; ?>
		</div>
		<div class="dlg__f">
			<button class="btn btn--line" type="button" data-close>Отменить</button>
			<?php if ( $office_groups ) : ?>
				<button class="btn btn--ink" type="submit">Создать проект</button>
			<?php endif; ?>
		</div>
	</form>
</dialog>
<?php office_status_menu(); ?>
