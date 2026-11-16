<?php
/**
 * Стена карточек: сводная проекта (экран 8) и справочник (экран 9). Карточки правятся в окне с тем же редактором.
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
$office_sections = (string) wp_json_encode( $office_list, JSON_UNESCAPED_UNICODE );
$office_filters  = static function () use ( $office_wall, $office_is_wall ): void {
	office_wall_filters( $office_wall, $office_is_wall );
};
?>
<main class="main main--soft<?php echo $office_is_wall ? ' main--board' : ''; ?>" id="main" data-wall="<?php echo esc_attr( $office_scope ); ?>"<?php echo $office_is_wall ? ' data-project="' . (int) $office_project['id'] . '"' : ' data-sections="' . esc_attr( $office_sections ) . '"'; ?>>
	<div class="page page--wide">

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
				)
			);
			?>
		<?php else : ?>
			<header class="page-head">
				<div class="page-head__top">
					<?php echo office_nav_toggle(); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
				</div>
				<div class="page-head__title-row">
					<h1 class="page-title">Справочник</h1>
				</div>
				<p class="page-head__meta">Общие карточки для всех проектов: промты, ссылки, контакты, данные.</p>
				<?php $office_filters(); ?>
			</header>
		<?php endif; ?>

		<p class="empty" data-wall-empty<?php echo $office_wall['total'] ? ' hidden' : ''; ?>>
			<?php echo $office_is_wall ? 'В информации проекта пока нет карточек: доступы, ссылки, контакты и промты проекта.' : 'В справочнике пока нет карточек: промты, ссылки и данные, которые нужны в любом проекте.'; ?>
			Добавь первую кнопкой «Новая карточка».
		</p>

		<div class="wall" data-wall-grid>
			<?php array_map( 'office_wall_card', $office_wall['cards'] ); ?>
		</div>

	</div>
</main>

<?php
if ( $office_is_wall ) {
	office_view(
		'parts/project-side',
		array(
			'project_id' => (int) $office_project['id'],
			'toggle'     => true,
		)
	);
}
?>
<template data-card-template><?php office_wall_card( office_blank_card() ); ?></template>
