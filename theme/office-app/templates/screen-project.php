<?php
/**
 * Проект: шапка с правкой на месте, фильтры, направления с деревом задач.
 * Правая колонка: заметки проекта и незавершённые чек-листы задач. «Скопировать как Markdown» и импорт — шаг 4.1.
 *
 * @package Office\App
 *
 * @var array<string,mixed> $args Экран.
 */

defined( 'ABSPATH' ) || exit;

$office_project = $args['data']['project'];
$office_dirs    = $args['data']['directions'];
$office_pid     = (int) $office_project['id'];
$office_groups  = Office\Core\Groups::all();
$office_group   = null;
foreach ( $office_groups as $office_g ) {
	if ( $office_g['id'] === $office_project['group_id'] ) {
		$office_group = $office_g;
	}
}
$office_base  = home_url( '/project/' . $office_pid . '/' );

$office_pnotes = Office\Core\Notes::for_node( $office_pid );
$office_open   = Office\Core\Checklists::open_in_project( $office_pid );
$office_cl_all = array_sum( array_column( $office_open, 'total' ) );
$office_cl_ok  = array_sum( array_column( $office_open, 'done' ) );
$office_tasks = office_count_tasks( $office_dirs );

$office_by_status = array_fill_keys( array_keys( OFFICE_APP_STATUSES ), 0 );
foreach ( $office_dirs as $office_d ) {
	foreach ( $office_d['children'] as $office_t ) {
		++$office_by_status[ $office_t['status'] ];
	}
}
?>
<main class="main main--side" id="main" data-project="<?php echo (int) $office_pid; ?>">
	<div class="page">

		<header class="page-head">
			<div class="page-head__top">
				<?php echo office_nav_toggle(); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
				<nav aria-label="Путь">
					<ol class="crumbs">
						<li><a href="<?php echo esc_url( home_url( '/' ) ); ?>">Проекты</a></li>
					</ol>
				</nav>
				<div class="page-head__actions">
					<details class="menu menu--end">
						<summary class="icon-btn" aria-label="Действия с проектом" title="Действия с проектом"><?php echo office_icon( 'more' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></summary>
						<div class="menu__list">
							<button class="menu__item" type="button" data-project-archive><?php echo office_icon( 'archive' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Отправить в архив</button>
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
			</div>
			<p class="page-head__meta" data-project-meta data-when="<?php echo esc_attr( office_when( $office_project['activity_at'] ) ); ?>">
				<?php
				echo esc_html(
					office_tasks_word( $office_tasks )
					. ' в ' . office_count( count( $office_dirs ), 'направлении', 'направлениях', 'направлениях' )
					. ', изменён ' . office_when( $office_project['activity_at'] )
				);
				?>
			</p>

			<nav class="tabs" aria-label="Разделы проекта">
				<a class="tabs__item" href="<?php echo esc_url( $office_base ); ?>" aria-current="page">Задачи</a>
				<a class="tabs__item" href="<?php echo esc_url( $office_base . 'board/' ); ?>">Канбан</a>
				<a class="tabs__item" href="<?php echo esc_url( $office_base . 'wall/' ); ?>">Сводная</a>
			</nav>

			<div class="filters">
				<div class="picks" role="radiogroup" aria-label="Статус">
					<label class="chip chip--pick"><input class="sr" type="radio" name="status-filter" value="all" checked data-status-filter>Все <span class="count" data-filter-count="all"><?php echo (int) $office_tasks; ?></span></label>
					<?php foreach ( OFFICE_APP_STATUSES as $office_key => $office_label ) : ?>
						<label class="chip chip--pick"><input class="sr" type="radio" name="status-filter" value="<?php echo esc_attr( $office_key ); ?>" data-status-filter><span class="st-dot" data-status="<?php echo esc_attr( $office_key ); ?>"></span><?php echo esc_html( $office_label ); ?> <span class="count" data-filter-count="<?php echo esc_attr( $office_key ); ?>"><?php echo (int) $office_by_status[ $office_key ]; ?></span></label>
					<?php endforeach; ?>
				</div>
				<label class="switch"><input type="checkbox" data-hide-done>Скрыть сделанные</label>
			</div>
		</header>

		<div data-dirs>
			<?php array_map( 'office_direction', $office_dirs ); ?>
		</div>

		<?php if ( ! $office_dirs ) : ?>
			<p class="empty" data-dirs-empty>Направлений нет: все в архиве. Добавь новое строкой ниже.</p>
		<?php endif; ?>

		<form class="add-row add-row--section" data-add-dir data-parent="<?php echo (int) $office_pid; ?>">
			<?php echo office_icon( 'plus', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
			<input type="text" name="title" maxlength="255" autocomplete="off" placeholder="Новое направление" aria-label="Новое направление">
			<span class="add-row__hint">Enter</span>
		</form>

	</div>
</main>

<aside class="side" aria-label="Заметки проекта и чек-листы задач">
	<div class="side__scroll">

		<section class="block" data-project-notes aria-labelledby="pn-title">
			<div class="block__head">
				<h2 class="section-title" id="pn-title">Заметки проекта <span class="count" data-snotes-count><?php echo count( $office_pnotes ); ?></span></h2>
				<button class="icon-btn icon-btn--sm" type="button" data-snote-full aria-label="Новая заметка в редакторе" title="Новая заметка в редакторе"><?php echo office_icon( 'pencil', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
			</div>
			<div data-snotes>
				<?php
				foreach ( $office_pnotes as $office_n ) {
					office_snote( $office_n );
				}
				?>
			</div>
			<label class="add-row" data-snote-add><?php echo office_icon( 'plus', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?><input type="text" maxlength="500" autocomplete="off" placeholder="Новая заметка" aria-label="Новая заметка проекта"><span class="add-row__hint">Enter</span></label>
		</section>

		<section class="block" aria-labelledby="pcl-title">
			<div class="block__head">
				<h2 class="section-title" id="pcl-title">Чек-листы <span class="count" data-cl-count><?php echo count( $office_open ); ?></span></h2>
				<span class="block__meta" data-cl-meta><?php echo $office_cl_all ? esc_html( $office_cl_ok . ' из ' . $office_cl_all ) : ''; ?></span>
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
<template data-row-template><?php office_tree_row( office_blank_node( 2 ), false ); ?></template>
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
