<?php
/**
 * Правая колонка проекта: чек-лист проекта (только команде), заметки проекта и незавершённые чек-листы задач. Общая для задач,
 * канбана и информации; на канбане колонка свёрнута и открывается кнопкой ($args['toggle']).
 *
 * @package Office\App
 *
 * @var array{project_id:int,toggle:bool} $args Параметры.
 */

defined( 'ABSPATH' ) || exit;

$office_pnotes = Office\Core\Notes::for_node( (int) $args['project_id'] );
$office_open   = Office\Core\Checklists::open_in_project( (int) $args['project_id'] );
// Чек-лист проекта видит только команда: у клиента нет ни разметки, ни данных (DECISIONS № 394).
$office_team   = office_can_manage();
$office_plists = $office_team ? Office\Core\Checklists::for_reader( (int) $args['project_id'], get_current_user_id() ) : array();
?>
<aside class="side<?php echo $args['toggle'] ? ' side--toggle' : ''; ?>" id="side" aria-label="Чек-лист проекта, заметки проекта и чек-листы задач">
	<div class="side__scroll">

		<?php if ( $office_team ) : ?>
			<div data-checklists data-project-checklist="<?php echo esc_attr( Office\Core\Checklists::PROJECT_TITLE ); ?>">
				<?php
				if ( ! $office_plists ) {
					$office_plists = array(
						array(
							'id'    => 0,
							'title' => Office\Core\Checklists::PROJECT_TITLE,
							'items' => array(),
						),
					);
				}
				foreach ( $office_plists as $office_plist ) {
					office_checklist_block( $office_plist, true );
				}
				?>
			</div>
		<?php endif; ?>

		<section class="block block--col" data-project-notes aria-labelledby="pn-title">
			<div class="block__head">
				<h2 class="section-title" id="pn-title">Заметки</h2>
				<button class="icon-btn icon-btn--sm" type="button" data-snote-full aria-label="Новая заметка в редакторе" title="Новая заметка в редакторе"><?php echo office_icon( 'pencil', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
			</div>
			<div data-snotes<?php echo Office\Core\Projects::client_count( (int) $args['project_id'] ) ? ' data-has-clients' : ''; ?>>
				<?php
				foreach ( $office_pnotes as $office_n ) {
					office_snote( $office_n );
				}
				?>
			</div>
		</section>

		<section class="block block--col" aria-labelledby="pcl-title">
			<div class="block__head">
				<h2 class="section-title" id="pcl-title">Чек-листы</h2>
			</div>
			<?php if ( ! $office_open ) : ?>
				<p class="block-empty">Незавершённых чек-листов нет.</p>
			<?php endif; ?>
			<ul data-column-checklists>
				<?php
				foreach ( $office_open as $office_t ) {
					office_column_task( $office_t );
				}
				?>
			</ul>
		</section>

	</div>
</aside>

<template data-snote-template><?php office_snote( office_blank_note() ); ?></template>
<?php if ( $office_team ) : ?>
	<template data-block-template>
		<?php
		office_checklist_block(
			array(
				'id'    => 0,
				'title' => '',
				'items' => array(),
			),
			true
		);
		?>
	</template>
	<template data-item-template>
		<?php
		office_checklist_item(
			array(
				'id'         => 0,
				'text'       => '',
				'done'       => false,
				'task_id'    => null,
				'task_title' => '',
				'task_url'   => '#',
			),
			true
		);
		?>
	</template>
<?php endif; ?>
