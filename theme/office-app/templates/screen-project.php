<?php
/**
 * Проект: шапка с правкой на месте, фильтры, направления с деревом задач.
 * Правая колонка: заметки проекта и незавершённые чек-листы задач. «Скопировать как Markdown» и импорт — обмен с чатом.
 *
 * @package Office\App
 *
 * @var array<string,mixed> $args Экран.
 */

defined( 'ABSPATH' ) || exit;

$office_project = $args['data']['project'];
$office_dirs    = $args['data']['directions'];
$office_pid     = (int) $office_project['id'];
$office_tasks   = office_count_tasks( $office_dirs );

$office_by_status = array_fill_keys( array_keys( OFFICE_APP_STATUSES ), 0 );
foreach ( $office_dirs as $office_d ) {
	foreach ( $office_d['children'] as $office_t ) {
		++$office_by_status[ $office_t['status'] ];
	}
}
?>
<main class="main main--side main--soft" id="main" data-project="<?php echo (int) $office_pid; ?>">
	<div class="page">

		<?php
		office_view(
			'parts/project-head',
			array(
				'project' => $office_project,
				'tab'     => 'tasks',
				'tasks'   => $office_tasks,
				'dirs'    => count( $office_dirs ),
				'filters' => static function () use ( $office_tasks, $office_by_status ): void {
					?>
					<div class="filters">
						<div class="picks" role="radiogroup" aria-label="Статус">
							<label class="chip chip--pick"><input class="sr" type="radio" name="status-filter" value="all" checked data-status-filter>Все <span class="count" data-filter-count="all"><?php echo (int) $office_tasks; ?></span></label>
							<?php foreach ( OFFICE_APP_STATUSES as $office_key => $office_label ) : ?>
								<label class="chip chip--pick"><input class="sr" type="radio" name="status-filter" value="<?php echo esc_attr( $office_key ); ?>" data-status-filter><span class="st-dot" data-status="<?php echo esc_attr( $office_key ); ?>"></span><?php echo esc_html( $office_label ); ?> <span class="count" data-filter-count="<?php echo esc_attr( $office_key ); ?>"><?php echo (int) $office_by_status[ $office_key ]; ?></span></label>
							<?php endforeach; ?>
						</div>
						<label class="switch"><input type="checkbox" data-hide-done>Скрыть сделанные</label>
					</div>
					<?php
				},
			)
		);
		?>

		<div data-dirs>
			<?php array_map( 'office_direction', $office_dirs ); ?>
		</div>

		<?php if ( ! $office_dirs ) : ?>
			<p class="empty" data-dirs-empty>Групп нет: все в архиве. Добавь новую строкой ниже.</p>
		<?php endif; ?>

		<form class="add-row add-row--section" data-add-dir data-parent="<?php echo (int) $office_pid; ?>">
			<?php echo office_icon( 'plus', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
			<input type="text" name="title" maxlength="255" autocomplete="off" placeholder="Добавить группу" aria-label="Добавить группу">
			<span class="add-row__hint">Enter</span>
		</form>

	</div>
</main>

<?php
office_view(
	'parts/project-side',
	array(
		'project_id' => $office_pid,
		'toggle'     => false,
	)
);
?>
<template data-row-template><?php office_tree_row( office_blank_node( 2 ), false, true, true ); ?></template>
<template data-dir-template>
	<?php
	office_direction(
		array(
			'id'       => 0,
			'title'    => '',
			'children' => array(),
		)
	);
	?>
</template>
<?php
office_status_menu();
