<?php
/**
 * Главная: проекты по группам, фильтр по группе, создание проекта.
 * Правая колонка: чек-листы задач «В работе».
 *
 * @package Office\App
 */

defined( 'ABSPATH' ) || exit;

$office_entries = office_grouped_projects();
$office_groups  = Office\Core\Groups::all();
$office_total   = 0;
$office_tasks   = 0;
$office_active  = Office\Core\Checklists::active( get_current_user_id() );
$office_a_count = 0;
foreach ( $office_active as $office_a ) {
	$office_a_count += count( $office_a['tasks'] );
}
foreach ( $office_entries as $office_entry ) {
	$office_total += count( $office_entry['projects'] );
	$office_tasks += array_sum( array_column( $office_entry['projects'], 'tasks' ) );
}
?>
<main class="main main--side" id="main">
	<div class="page">

		<header class="page-head">
			<div class="page-head__top">
				<?php echo office_nav_toggle(); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
				<div class="page-head__actions">
					<details class="menu menu--end" id="new-project" data-new-project>
						<summary class="btn btn--primary" aria-label="Создать проект"><?php echo office_icon( 'plus' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?><span class="btn__label">Создать проект</span></summary>
						<?php if ( $office_groups ) : ?>
							<form class="menu__list menu__list--form" aria-label="Новый проект" novalidate>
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
								<button class="btn btn--primary" type="submit">Создать проект</button>
							</form>
						<?php else : ?>
							<div class="menu__list menu__list--form">
								<p>Сначала добавь группу проектов в <a class="text-link" href="<?php echo esc_url( home_url( '/settings/' ) ); ?>">настройках</a>.</p>
							</div>
						<?php endif; ?>
					</details>
				</div>
			</div>
			<div class="page-head__title-row">
				<h1 class="page-title">Проекты</h1>
			</div>
			<p class="page-head__meta">
				<?php echo esc_html( office_count( $office_total, 'проект', 'проекта', 'проектов' ) . ', ' . office_count( $office_tasks, 'задача', 'задачи', 'задач' ) ); ?>
			</p>
			<?php if ( count( $office_entries ) > 1 ) : ?>
				<div class="filters">
					<div class="picks" role="radiogroup" aria-label="Группа">
						<label class="chip chip--pick"><input class="sr" type="radio" name="group-filter" value="all" checked data-group-filter>Все <span class="count"><?php echo (int) $office_total; ?></span></label>
						<?php foreach ( $office_entries as $office_entry ) : ?>
							<label class="chip chip--pick"><input class="sr" type="radio" name="group-filter" value="<?php echo (int) $office_entry['group']['id']; ?>" data-group-filter><?php echo esc_html( $office_entry['group']['name'] ); ?> <span class="count"><?php echo count( $office_entry['projects'] ); ?></span></label>
						<?php endforeach; ?>
					</div>
				</div>
			<?php endif; ?>
		</header>

		<?php if ( ! $office_entries ) : ?>
			<section class="group">
				<div class="panel empty">
					<p>Проектов пока нет. Первый создаётся кнопкой «Создать проект» вверху.</p>
				</div>
			</section>
		<?php endif; ?>

		<?php foreach ( $office_entries as $office_entry ) : ?>
			<?php $office_gid = (int) $office_entry['group']['id']; ?>
			<section class="group" data-group="<?php echo (int) $office_gid; ?>" aria-labelledby="g<?php echo (int) $office_gid; ?>-title">
				<div class="block__head">
					<h2 class="section-title" id="g<?php echo (int) $office_gid; ?>-title"><?php echo esc_html( $office_entry['group']['name'] ); ?> <span class="count"><?php echo count( $office_entry['projects'] ); ?></span></h2>
				</div>
				<ul class="panel">
					<?php foreach ( $office_entry['projects'] as $office_p ) : ?>
						<li><a class="row row--lg" href="<?php echo esc_url( $office_p['url'] ); ?>"><span class="row__text"><?php echo esc_html( $office_p['title'] ); ?></span><span class="stats">
							<?php
							foreach ( OFFICE_APP_STATUSES as $office_status => $office_label ) :
								$office_n = (int) $office_p['counts'][ $office_status ];
								?>
								<span class="stat"<?php echo 0 === $office_n ? ' data-zero' : ''; ?> data-tip="<?php echo esc_attr( $office_label . ': ' . $office_n ); ?>"><span class="st-dot" data-status="<?php echo esc_attr( $office_status ); ?>"></span><span class="sr"><?php echo esc_html( $office_label ); ?>:</span><?php echo (int) $office_n; ?></span>
							<?php endforeach; ?>
						</span><span class="row__time"><span class="sr">Изменён</span> <?php echo esc_html( office_when( $office_p['activity_at'] ) ); ?></span></a></li>
					<?php endforeach; ?>
				</ul>
			</section>
		<?php endforeach; ?>

	</div>
</main>

<aside class="side" aria-label="Чек-листы задач в работе">
	<div class="side__scroll">
		<section class="block" aria-labelledby="work-title">
			<div class="block__head">
				<h2 class="section-title" id="work-title">Чек-листы в работе <span class="count"><?php echo (int) $office_a_count; ?></span></h2>
				<span class="block__meta"><?php echo $office_active ? esc_html( office_count( count( $office_active ), 'проект', 'проекта', 'проектов' ) ) : ''; ?></span>
			</div>
			<?php if ( ! $office_active ) : ?>
				<p class="block-empty">Здесь появятся чек-листы задач со статусом «В работе».</p>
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
	</div>
</aside>
