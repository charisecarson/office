<?php
/**
 * Шапка проекта: путь, действия (в том числе срок, категория и «не показывать в календаре»), название и группа с правкой
 * на месте, вкладки. Общая для задач, канбана и информации.
 * Строку фильтров выводит сам экран через $args['filters'].
 *
 * @package Office\App
 *
 * @var array{project:array<string,mixed>,tab:string,tasks:int,dirs:int,filters:callable} $args Параметры.
 */

defined( 'ABSPATH' ) || exit;

$office_project = $args['project'];
$office_pid     = (int) $office_project['id'];
$office_groups  = Office\Core\Groups::all();
$office_group   = null;
foreach ( $office_groups as $office_g ) {
	if ( $office_g['id'] === $office_project['group_id'] ) {
		$office_group = $office_g;
	}
}
$office_due      = (string) ( $office_project['due_on'] ?? '' );
$office_off      = ! empty( $office_project['calendar_off'] );
$office_category = '';
foreach ( Office\Core\Categories::all() as $office_c ) {
	if ( $office_c['id'] === ( $office_project['category_id'] ?? null ) ) {
		$office_category = $office_c['name'];
	}
}
$office_base = home_url( '/project/' . $office_pid . '/' );
$office_tabs = array(
	'tasks' => array( 'Задачи', $office_base ),
	'board' => array( 'Канбан', $office_base . 'board/' ),
	'wall'  => array( 'Информация', $office_base . 'wall/' ),
);
?>
<header class="page-head">
	<div class="page-head__top">
		<?php echo office_nav_toggle(); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
		<nav aria-label="Путь">
			<ol class="crumbs">
				<li><a href="<?php echo esc_url( home_url( '/' ) ); ?>">Проекты</a></li>
			</ol>
		</nav>
		<div class="page-head__actions">
			<?php office_export_menu( $office_pid ); ?>
			<details class="menu menu--end">
				<summary class="icon-btn" aria-label="Действия с проектом" title="Действия с проектом"><?php echo office_icon( 'more' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></summary>
				<div class="menu__list">
					<button class="menu__item" type="button" data-import><?php echo office_icon( 'import' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Импорт из Markdown</button>
					<button class="menu__item" type="button" data-project-due="<?php echo esc_attr( $office_due ); ?>" data-today="<?php echo esc_attr( wp_date( 'Y-m-d' ) ); ?>"><?php echo office_icon( 'calendar' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?><span class="menu__item-text">Срок проекта…<small data-project-due-label><?php echo esc_html( $office_due ? office_day_label( $office_due ) : 'не задан' ); ?></small></span></button>
					<button class="menu__item" type="button" data-project-category="<?php echo (int) ( $office_project['category_id'] ?? 0 ); ?>"><?php echo office_icon( 'tag' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?><span class="menu__item-text">Категория…<small data-project-category-label><?php echo esc_html( '' !== $office_category ? $office_category : 'без категории' ); ?></small></span></button>
					<button class="menu__item menu__item--nowrap" type="button" data-project-calendar="<?php echo $office_off ? '0' : '1'; ?>"><?php echo office_icon( $office_off ? 'calendar' : 'calendar-off' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?><span data-project-calendar-label><?php echo $office_off ? 'Показывать в календаре' : 'Не показывать в календаре'; ?></span></button>
					<button class="menu__item menu__item--gap" type="button" data-project-archive><?php echo office_icon( 'archive' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Отправить в архив</button>
				</div>
			</details>
		</div>
	</div>

	<div class="page-head__title-row">
		<h1 class="page-title" data-edit-title data-node="<?php echo (int) $office_pid; ?>"><?php echo esc_html( $office_project['title'] ); ?></h1>

		<details class="menu" data-group-menu>
			<summary class="chip" aria-label="<?php echo esc_attr( 'Группа: ' . ( $office_group['name'] ?? 'без группы' ) . '. Изменить' ); ?>"><span data-group-name><?php echo esc_html( $office_group['name'] ?? 'Без группы' ); ?></span><?php echo office_icon( 'chev-down', 'icon--sm icon--chev' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></summary>
			<div class="menu__list">
				<?php foreach ( $office_groups as $office_g ) : ?>
					<button class="menu__item" type="button" data-group-id="<?php echo (int) $office_g['id']; ?>"<?php echo $office_g['id'] === $office_project['group_id'] ? ' aria-current="true"' : ''; ?>><?php echo esc_html( $office_g['name'] ); ?><?php echo office_icon( 'check', 'icon--current' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
				<?php endforeach; ?>
			</div>
		</details>
		<?php office_when_menu( $office_project['created_at'] ?? null, $office_project['activity_at'], false ); ?>
	</div>

	<nav class="tabs" aria-label="Разделы проекта">
		<?php foreach ( $office_tabs as $office_key => $office_tab ) : ?>
			<a class="tabs__item" href="<?php echo esc_url( $office_tab[1] ); ?>"<?php echo $office_key === $args['tab'] ? ' aria-current="page"' : ''; ?>><?php echo esc_html( $office_tab[0] ); ?></a>
		<?php endforeach; ?>
	</nav>

	<?php call_user_func( $args['filters'] ); ?>
</header>
