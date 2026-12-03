<?php
/**
 * Проект (макет `project.*`): шапка с правкой на месте, фильтры, направления в две колонки (слева шире), статистика внизу.
 * Правая колонка сетки — заметки проекта отдельными карточками, ниже вторая строка направлений; на телефоне порядок: заметки,
 * левая колонка, правая. Колонка направления хранится на сервере (`dir_col`). Правая колонка страницы: «Сегодня» и чек-лист проекта. «Скопировать как Markdown» и импорт — обмен с чатом.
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
<main class="main" id="main" data-project="<?php echo (int) $office_pid; ?>">

		<?php
		office_view(
			'parts/project-head',
			array(
				'project' => $office_project,
				'tab'     => 'tasks',
				'tasks'   => $office_tasks,
				'dirs'    => count( $office_dirs ),
				'view'    => static function (): void {
					?>
					<div class="seg" role="group" aria-label="Вид" data-dir-view>
						<button type="button" data-view="cols" aria-pressed="true"><?php echo office_icon( 'grid', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Колонки</button>
						<button type="button" data-view="list" aria-pressed="false"><?php echo office_icon( 'list', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Список</button>
					</div>
					<?php
				},
				'filters' => static function () use ( $office_tasks, $office_by_status, $office_pid ): void {
					?>
					<div class="picks" role="radiogroup" aria-label="Статус">
						<label class="chip chip--pick"><input class="sr" type="radio" name="status-filter" value="all" checked data-status-filter>Все <span class="count" data-filter-count="all"><?php echo (int) $office_tasks; ?></span></label>
						<?php foreach ( OFFICE_APP_STATUSES as $office_key => $office_label ) : ?>
							<label class="chip chip--pick"><input class="sr" type="radio" name="status-filter" value="<?php echo esc_attr( $office_key ); ?>" data-status-filter><span class="st-dot" data-status="<?php echo esc_attr( $office_key ); ?>"></span><?php echo esc_html( $office_label ); ?> <span class="count" data-filter-count="<?php echo esc_attr( $office_key ); ?>"><?php echo (int) $office_by_status[ $office_key ]; ?></span></label>
						<?php endforeach; ?>
					</div>
					<div class="navg__r">
						<label class="switch"><input type="checkbox" data-hide-done>Скрыть сделанные</label>
						<?php office_io_button( 'project', $office_pid ); ?>
					</div>
					<?php
				},
			)
		);
		$office_left  = array_values( array_filter( $office_dirs, static fn( $d ) => empty( $d['dir_col'] ) ) );
		$office_right = array_values( array_filter( $office_dirs, static fn( $d ) => ! empty( $d['dir_col'] ) ) );
		?>

		<div class="dcols" data-dirs data-view="cols">
			<?php office_project_notes( $office_pid ); ?>
			<div class="dcol" data-col="0" role="group" aria-label="Направления, левая колонка"><?php array_map( 'office_direction', $office_left ); ?></div>
			<div class="dcol" data-col="1" role="group" aria-label="Направления, правая колонка"><?php array_map( 'office_direction', $office_right ); ?></div>
		</div>

		<p class="empty" data-dirs-empty<?php echo $office_dirs ? ' hidden' : ''; ?>>Направлений нет: все в архиве. Добавь новое кнопкой ниже.</p>

		<button class="adddir" type="button" data-add-dir-open><?php echo office_icon( 'plus' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Новое направление</button>
		<form class="addf adddir__form" data-add-dir data-parent="<?php echo (int) $office_pid; ?>" hidden>
			<?php echo office_icon( 'plus', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
			<input type="text" name="title" maxlength="255" autocomplete="off" placeholder="Название нового направления" aria-label="Название нового направления">
			<kbd>Enter</kbd>
		</form>

		<?php office_project_stats( $office_project, $office_dirs ); ?>

</main>

<?php
office_view(
	'parts/project-side',
	array(
		'project_id' => $office_pid,
		'screen'     => 'project',
		'blocks'     => $office_project['blocks'] ?? array(),
	)
);
?>
<template data-row-template><?php office_task_row( office_blank_node( 2 ) ); ?></template>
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
