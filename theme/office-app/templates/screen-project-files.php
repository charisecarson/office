<?php
/**
 * Вкладка «Файлы» проекта (шаг К1, DECISIONS № 882): все файлы проекта, его задач и пунктов сбора материалов списком, новые сверху.
 * Включается в настройках проекта (по умолчанию выключена). Справа колонка проекта («Сегодня», чек-лист), как у канбана. Файлы можно загрузить, удалить один или все.
 *
 * @package Office\App
 *
 * @var array<string,mixed> $args Экран.
 */

defined( 'ABSPATH' ) || exit;

$office_project = $args['data']['project'];
$office_files   = $args['data']['files'];
$office_pid     = (int) $office_project['id'];
$office_total   = count( $office_files );
?>
<main class="main" id="main" data-project-files data-project="<?php echo (int) $office_pid; ?>">

		<?php
		office_view(
			'parts/project-head',
			array(
				'project' => $office_project,
				'tab'     => 'files',
				'tasks'   => 0,
				'dirs'    => 0,
				'filters' => static function () use ( $office_total ): void {
					?>
					<span class="navg__l" data-pfiles-label><?php echo esc_html( $office_total ? 'Файлов в проекте: ' . $office_total : 'Файлов пока нет' ); ?></span>
					<div class="navg__r">
						<button class="sbtn" type="button" data-file-pick><?php echo office_icon( 'plus', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Выбрать файлы</button>
						<button class="sbtn" type="button" data-pfiles-sort aria-label="Сортировка по дате: сначала новые"<?php echo $office_total > 1 ? '' : ' hidden'; ?>><?php echo office_icon( 'chev-down', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?><span data-pfiles-sort-label>Сначала новые</span></button>
						<?php office_files_buttons( 'data-pfiles-clear', 'Удалить все файлы в проекте', $office_total ); ?>
					</div>
					<?php
				},
			)
		);
		?>

		<section class="tpage pfiles" aria-label="Файлы проекта">
			<?php office_files_selectall( $office_total ); ?>
			<ul class="files" data-pfiles-list>
				<?php
				foreach ( $office_files as $office_f ) {
					office_file_row( $office_f, 'project' );
				}
				?>
			</ul>
			<div class="drop" data-drop>
				<span>Перетащи файлы сюда</span>
				<small>до 20 МБ каждый; файлы прикрепятся к проекту</small>
				<button class="sbtn" type="button" data-file-pick>Выбрать файлы</button>
				<input type="file" multiple hidden data-file-input>
			</div>
			<p class="empty" data-pfiles-empty<?php echo $office_total ? ' hidden' : ''; ?>>В этом проекте файлов пока нет. Файлы появляются здесь, когда их прикладывают к проекту, его задачам и пунктам сбора материалов; прикладывать — во вкладке «Файлы» задачи.</p>
		</section>
</main>

<?php
office_view(
	'parts/project-side',
	array(
		'project_id' => $office_pid,
		'screen'     => 'board',
		'blocks'     => $office_project['blocks'] ?? array(),
	)
);
?>
<template data-pfile-template>
<?php
office_file_row(
	array(
		'id'         => 0,
		'note_id'    => 0,
		'name'       => '',
		'mime'       => '',
		'size'       => 0,
		'is_image'   => false,
		'url'        => '/',
		'created_at' => '',
		'source'     => array(
			'kind'  => 'project',
			'title' => '',
			'url'   => '#',
		),
	),
	'project'
);
?>
</template>
