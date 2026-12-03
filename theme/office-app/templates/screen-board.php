<?php
/**
 * Канбан проекта (макет `board.*`): четыре колонки по статусам, карточка — задача.
 *
 * @package Office\App
 *
 * @var array<string,mixed> $args Экран.
 */

defined( 'ABSPATH' ) || exit;

$office_project = $args['data']['project'];
$office_board   = $args['data']['board'];
$office_pid     = (int) $office_project['id'];
// Неявное «Общее» (№ 719): фильтра по направлениям и подписи направления на карточках нет.
$office_flat = ! empty( $office_board['directions'][0]['implicit'] );
?>
<main class="main" id="main" data-board data-project="<?php echo (int) $office_pid; ?>"<?php echo $office_flat ? ' data-flat' : ''; ?>>

		<?php
		office_view(
			'parts/project-head',
			array(
				'project' => $office_project,
				'tab'     => 'board',
				'tasks'   => (int) $office_board['total'],
				'dirs'    => count( $office_board['directions'] ),
				'filters' => static function () use ( $office_board, $office_flat, $office_pid ): void {
					?>
					<div class="picks" role="radiogroup" aria-label="Направление"<?php echo $office_flat ? ' hidden' : ''; ?>>
						<label class="chip chip--pick"><input class="sr" type="radio" name="direction-filter" value="all" checked data-direction-filter>Все <span class="count"><?php echo (int) $office_board['total']; ?></span></label>
						<?php foreach ( $office_board['directions'] as $office_d ) : ?>
							<label class="chip chip--pick"><input class="sr" type="radio" name="direction-filter" value="<?php echo (int) $office_d['id']; ?>" data-dir-title="<?php echo esc_attr( $office_d['title'] ); ?>" data-direction-filter><?php echo esc_html( $office_d['title'] ); ?> <span class="count"><?php echo (int) $office_d['tasks']; ?></span></label>
						<?php endforeach; ?>
					</div>
					<button class="sbtn" type="button" data-layout-reset hidden>Вернуть раскладку</button>
					<div class="navg__r">
						<label class="switch"><input type="checkbox" data-hide-done>Скрыть сделанные</label>
						<?php office_io_button( 'project', $office_pid ); ?>
					</div>
					<?php
				},
			)
		);
		?>

		<?php if ( 0 === (int) $office_board['total'] ) : ?>
			<p class="empty" data-board-empty>Задач пока нет. Добавь их на вкладке «Задачи» или полем «Новая задача» в колонке.</p>
		<?php endif; ?>

		<div class="board" data-board-cols>
			<?php foreach ( $office_board['columns'] as $office_col ) : ?>
				<?php
				$office_status = (string) $office_col['status'];
				$office_name   = OFFICE_APP_STATUSES[ $office_status ];
				?>
				<section class="bcol" data-col="<?php echo esc_attr( $office_status ); ?>" aria-labelledby="col-<?php echo esc_attr( $office_status ); ?>">
					<div class="bcol__h">
						<span class="st-dot" data-status="<?php echo esc_attr( $office_status ); ?>"></span>
						<h2 class="bcol__n" id="col-<?php echo esc_attr( $office_status ); ?>"><?php echo esc_html( $office_name ); ?></h2>
						<span class="bcol__c" data-col-count><?php echo count( $office_col['cards'] ); ?></span>
						<button class="icon-btn bcol__tog" type="button" data-col-toggle aria-expanded="true" aria-label="<?php echo esc_attr( 'Колонка «' . $office_name . '»: свернуть' ); ?>" title="Свернуть"><?php echo office_icon( 'chev-down', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
					</div>
					<div class="bcol__b">
						<ul class="bcol__l" data-column="<?php echo esc_attr( $office_status ); ?>" aria-labelledby="col-<?php echo esc_attr( $office_status ); ?>">
							<?php array_map( 'office_board_card', $office_col['cards'] ); ?>
						</ul>
						<button class="bcol__all" type="button" data-col-all hidden></button>
						<form class="addf" data-add-card data-status="<?php echo esc_attr( $office_status ); ?>">
							<?php echo office_icon( 'plus', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
							<input type="text" name="title" maxlength="255" autocomplete="off" placeholder="Новая задача" aria-label="<?php echo esc_attr( 'Новая задача в колонке «' . $office_name . '»' ); ?>">
							<kbd>Enter</kbd>
						</form>
					</div>
				</section>
			<?php endforeach; ?>
		</div>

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
<template data-card-template>
	<?php
	office_board_card(
		array(
			'id'        => 0,
			'title'     => '',
			'status'    => 'none',
			'flag'      => 'none',
			'url'       => '#',
			'pinned'    => false,
			'direction' => array(
				'id'    => 0,
				'title' => '',
			),
			'checklist' => array(
				'done'  => 0,
				'total' => 0,
			),
			'subtasks'  => array(
				'done'  => 0,
				'total' => 0,
			),
		)
	);
	?>
</template>
