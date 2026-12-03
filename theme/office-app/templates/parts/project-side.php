<?php
/**
 * Правая колонка проекта: «Сегодня», «Заметки», единый чек-лист проекта, сбор материалов и оплаты (только команде, если включены в настройках
 * проекта). Заметки проекта колонку покинули: они блок списка задач (DECISIONS № 600). Общая для задач, канбана и информации; сворачивается кнопкой «Свернуть колонку» в строке пути.
 *
 * @package Office\App
 *
 * @var array{project_id:int,screen:string,blocks?:array<string,bool>} $args Параметры: экран для блока «Сегодня» (project или board)
 *      и блоки, включённые в настройках проекта (DECISIONS № 579).
 */

defined( 'ABSPATH' ) || exit;

// Чек-лист проекта видит только команда: у клиента нет ни разметки, ни данных (DECISIONS № 394, 428).
$office_team = office_can_manage();
?>
<?php office_rcol_start( 'Сегодня, заметки и чек-лист проекта' ); ?>

		<?php office_today_block( $args['screen'] ); ?>
		<?php office_general_list_slot( 'rcol' ); ?>
		<?php
		if ( $office_team ) {
			office_checklist_panel( Office\Core\Checklists::for_node( (int) $args['project_id'] ), 0, ! isset( $args['blocks']['checklist'] ) || ! empty( $args['blocks']['checklist'] ) );
			office_view(
				'parts/project-info',
				array(
					'project_id' => (int) $args['project_id'],
					'blocks'     => $args['blocks'] ?? array(),
				)
			);
		}
		?>

<?php office_rcol_end( true ); ?>

<?php if ( $office_team ) : ?>
	<?php office_checklist_templates(); ?>
<?php endif; ?>
