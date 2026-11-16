<?php
/**
 * Канбан проекта: четыре колонки по статусам, карточка — задача. Правая колонка свёрнута и открывается кнопкой.
 *
 * @package Office\App
 *
 * @var array<string,mixed> $args Экран.
 */

defined( 'ABSPATH' ) || exit;

$office_project = $args['data']['project'];
$office_board   = $args['data']['board'];
$office_pid     = (int) $office_project['id'];
?>
<main class="main main--board main--soft" id="main" data-board data-project="<?php echo (int) $office_pid; ?>">
	<div class="page page--wide">

		<?php
		office_view(
			'parts/project-head',
			array(
				'project' => $office_project,
				'tab'     => 'board',
				'tasks'   => (int) $office_board['total'],
				'dirs'    => count( $office_board['directions'] ),
				'filters' => static function () use ( $office_board ): void {
					?>
					<div class="filters">
						<div class="picks" role="radiogroup" aria-label="Группа">
							<label class="chip chip--pick"><input class="sr" type="radio" name="direction-filter" value="all" checked data-direction-filter>Все <span class="count"><?php echo (int) $office_board['total']; ?></span></label>
							<?php foreach ( $office_board['directions'] as $office_d ) : ?>
								<label class="chip chip--pick"><input class="sr" type="radio" name="direction-filter" value="<?php echo (int) $office_d['id']; ?>" data-direction-filter><?php echo esc_html( $office_d['title'] ); ?> <span class="count"><?php echo (int) $office_d['tasks']; ?></span></label>
							<?php endforeach; ?>
						</div>
						<button class="btn btn--soft btn--toggle" type="button" aria-pressed="true" aria-expanded="true" aria-controls="side" data-side-toggle><?php echo office_icon( 'panel-right', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Посты и чек-листы</button>
					</div>
					<?php
				},
			)
		);
		?>

		<?php if ( 0 === (int) $office_board['total'] ) : ?>
			<p class="empty" data-board-empty>Задач пока нет. Добавь их на вкладке «Задачи».</p>
		<?php endif; ?>

		<div class="board">
			<?php foreach ( $office_board['columns'] as $office_col ) : ?>
				<?php $office_status = (string) $office_col['status']; ?>
				<section class="board__col" aria-labelledby="col-<?php echo esc_attr( $office_status ); ?>">
					<div class="block__head">
						<span class="st-dot" data-status="<?php echo esc_attr( $office_status ); ?>"></span>
						<h2 class="section-title" id="col-<?php echo esc_attr( $office_status ); ?>"><?php echo esc_html( OFFICE_APP_STATUSES[ $office_status ] ); ?> <span class="count" data-col-count><?php echo count( $office_col['cards'] ); ?></span></h2>
					</div>
					<ul class="board__list" data-column="<?php echo esc_attr( $office_status ); ?>" aria-labelledby="col-<?php echo esc_attr( $office_status ); ?>">
						<?php array_map( 'office_board_card', $office_col['cards'] ); ?>
					</ul>
				</section>
			<?php endforeach; ?>
		</div>

	</div>
</main>

<?php
office_view(
	'parts/project-side',
	array(
		'project_id' => $office_pid,
		'toggle'     => true,
	)
);
office_status_menu();
