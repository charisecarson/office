<?php
/**
 * Блог-формат для «Информации» проекта (экран 8) и «Справочника» (экран 9):
 * две колонки (слева фильтры, поиск, разделы и типы; справа лента/сетка карточек и всплывающее окно чтения).
 *
 * @package Office\App
 *
 * @var array<string,mixed> $args Экран.
 */

defined( 'ABSPATH' ) || exit;

$office_scope   = (string) $args['data']['scope'];
$office_wall    = $args['data']['wall'];
$office_project = $args['data']['project'] ?? null;
$office_is_wall = 'wall' === $office_scope;
$office_list    = array();
foreach ( $office_wall['sections'] ?? array() as $office_s ) {
	$office_list[] = array(
		'id'   => $office_s['id'],
		'name' => $office_s['name'],
	);
}
$office_sections      = (string) wp_json_encode( $office_list, JSON_UNESCAPED_UNICODE );
$office_section_names = office_wall_section_names( $office_wall );
$office_filters       = static function () use ( $office_is_wall, $office_project ): void {
	if ( $office_is_wall && $office_project ) {
		echo '<div class="filters__end">';
		office_io_button( 'project', (int) $office_project['id'] );
		echo '</div>';
	}
};
?>
<main class="main<?php echo $office_is_wall ? '' : ' main--soft'; ?>" id="main" data-wall="<?php echo esc_attr( $office_scope ); ?>"<?php echo $office_is_wall ? ' data-project="' . (int) $office_project['id'] . '"' : ''; ?> data-sections="<?php echo esc_attr( $office_sections ); ?>">

		<?php if ( $office_is_wall ) : ?>
			<?php
			office_view(
				'parts/project-head',
				array(
					'project' => $office_project,
					'tab'     => 'wall',
					'tasks'   => (int) $office_project['tasks'],
					'dirs'    => (int) $office_project['dirs'],
					'filters' => $office_filters,
					'actions' => 'office_wall_new_button',
				)
			);
			?>
		<?php else : ?>
			<?php office_mbar(); ?>

			<div class="pathbar">
				<nav aria-label="Путь">
					<ol class="crumbs">
						<li><a href="<?php echo esc_url( home_url( '/' ) ); ?>">Главная</a></li>
					</ol>
				</nav>
			</div>

			<header class="ttl">
				<h1 class="page-title">Справочник</h1>
				<span class="ttl__meta"><span data-wall-stat><?php echo esc_html( office_count( (int) $office_wall['total'], 'запись', 'записи', 'записей' ) ); ?></span> · статьи, промты, ссылки, контакты и данные</span>
				<div class="ttl__a"><?php office_wall_reference_actions(); ?></div>
			</header>

			<div class="page page--wide">
		<?php endif; ?>

		<div class="wblog-lay" data-wall-lay>
			<?php office_wall_sidebar( $office_wall ); ?>

			<div class="wblog-res">
				<?php office_wall_toolbar( $office_wall ); ?>

				<p class="empty" data-wall-empty<?php echo $office_wall['total'] ? ' hidden' : ''; ?>>
					<?php echo $office_is_wall ? 'В информации проекта пока нет записей: статьи, доступы, ссылки, контакты и промты проекта. Добавь первую кнопкой «Новая запись». Заметки к проекту — в колонке справа.' : 'В справочнике пока нет записей: статьи, промты, ссылки и данные, которые нужны в любом проекте. Добавь первую кнопкой «Новая запись».'; ?>
				</p>

				<div class="wblog-grid" data-wall-grid data-cols="2">
					<?php
					foreach ( $office_wall['cards'] as $office_card ) {
						office_wall_card( $office_card, $office_section_names );
					}
					?>
				</div>

				<div class="wall__none" data-wall-nomatch hidden>
					<p>Нет подходящих записей</p>
					<button class="sbtn" type="button" data-wall-reset>Сбросить фильтры</button>
				</div>
			</div>
		</div>

	<?php if ( ! $office_is_wall ) : ?>
	</div>
	<?php endif; ?>
</main>

<?php
if ( $office_is_wall ) {
	office_view(
		'parts/project-side',
		array(
			'project_id' => (int) $office_project['id'],
			'screen'     => 'board',
			'blocks'     => $office_project['blocks'] ?? array(),
		)
	);
}
?>
<template data-card-template><?php office_wall_card( office_blank_card() ); ?></template>
