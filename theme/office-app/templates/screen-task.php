<?php
/**
 * Задача, каркас шага 3.2: путь, название, статус, метка, перенос, архив и подзадачи.
 * Заметки, закрепы, чек-лист и файлы — шаг 3.3, «Скопировать как Markdown» и импорт — шаг 4.1.
 *
 * @package Office\App
 *
 * @var array<string,mixed> $args Экран.
 */

defined( 'ABSPATH' ) || exit;

$office_task     = $args['data']['task'];
$office_project  = $args['data']['project'];
$office_path     = $args['data']['path'];
$office_children = $args['data']['children'];
$office_id       = (int) $office_task['id'];
$office_parent   = end( $office_path );
$office_status   = (string) $office_task['status'];
$office_flag     = (string) $office_task['flag'];
$office_done     = count( array_filter( $office_children, static fn( $c ) => 'done' === $c['status'] ) );
$office_kind     = $office_task['depth'] > 2 ? 'подзадачей' : 'задачей';
?>
<main class="main main--side" id="main" data-task="<?php echo (int) $office_id; ?>" data-project="<?php echo (int) $office_project['id']; ?>" data-parent="<?php echo (int) $office_parent['id']; ?>" data-back="<?php echo esc_url( $office_parent['url'] ); ?>">
	<div class="page">
		<div class="page__main">

			<header class="page-head">
				<div class="page-head__top">
					<?php echo office_nav_toggle(); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
					<nav aria-label="Путь">
						<ol class="crumbs">
							<?php foreach ( $office_path as $office_a ) : ?>
								<li><a href="<?php echo esc_url( $office_a['url'] ); ?>"><?php echo esc_html( $office_a['title'] ); ?></a></li>
							<?php endforeach; ?>
						</ol>
					</nav>
					<div class="page-head__actions">
						<details class="menu menu--end">
							<summary class="icon-btn" aria-label="<?php echo esc_attr( 'Действия с ' . $office_kind ); ?>" title="<?php echo esc_attr( 'Действия с ' . $office_kind ); ?>"><?php echo office_icon( 'more' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></summary>
							<div class="menu__list">
								<button class="menu__item" type="button" data-task-move><?php echo office_icon( 'move' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Переместить</button>
								<button class="menu__item menu__item--gap" type="button" data-task-archive><?php echo office_icon( 'archive' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Отправить в архив</button>
							</div>
						</details>
					</div>
				</div>

				<div class="page-head__title-row">
					<h1 class="page-title" data-edit-title data-node="<?php echo (int) $office_id; ?>"><?php echo esc_html( $office_task['title'] ); ?></h1>

					<details class="menu" data-chip-menu="status">
						<summary class="chip" aria-label="<?php echo esc_attr( 'Статус: ' . OFFICE_APP_STATUSES[ $office_status ] . '. Изменить' ); ?>"><span class="st-dot" data-status="<?php echo esc_attr( $office_status ); ?>"></span><span data-chip-label><?php echo esc_html( OFFICE_APP_STATUSES[ $office_status ] ); ?></span><?php echo office_icon( 'chev-down', 'icon--sm icon--chev' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></summary>
						<div class="menu__list">
							<?php foreach ( OFFICE_APP_STATUSES as $office_key => $office_label ) : ?>
								<button class="menu__item" type="button" data-set-status="<?php echo esc_attr( $office_key ); ?>"<?php echo $office_key === $office_status ? ' aria-current="true"' : ''; ?>><span class="st-dot" data-status="<?php echo esc_attr( $office_key ); ?>"></span><?php echo esc_html( $office_label ); ?><?php echo office_icon( 'check', 'icon--current' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
							<?php endforeach; ?>
						</div>
					</details>

					<details class="menu" data-chip-menu="flag">
						<summary class="chip" aria-label="<?php echo esc_attr( 'Метка: ' . OFFICE_APP_FLAGS[ $office_flag ] . '. Изменить' ); ?>"><svg class="icon icon--sm flag" data-flag="<?php echo esc_attr( $office_flag ); ?>" aria-hidden="true"><use href="#i-flag"/></svg><span data-chip-label><?php echo esc_html( OFFICE_APP_FLAGS[ $office_flag ] ); ?></span><?php echo office_icon( 'chev-down', 'icon--sm icon--chev' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></summary>
						<div class="menu__list">
							<?php foreach ( OFFICE_APP_FLAGS as $office_key => $office_label ) : ?>
								<button class="menu__item" type="button" data-set-flag="<?php echo esc_attr( $office_key ); ?>"<?php echo $office_key === $office_flag ? ' aria-current="true"' : ''; ?>><svg class="icon icon--sm flag" data-flag="<?php echo esc_attr( $office_key ); ?>" aria-hidden="true"><use href="#i-flag"/></svg><?php echo esc_html( $office_label ); ?><?php echo office_icon( 'check', 'icon--current' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
							<?php endforeach; ?>
						</div>
					</details>
				</div>
				<p class="page-head__meta">
					<?php echo esc_html( 'Создана ' . office_when( $office_task['created_at'] ) . ', изменена ' . office_when( $office_task['updated_at'] ) ); ?>
				</p>
			</header>

			<section class="feed" aria-labelledby="feed-title">
				<div class="feed__head">
					<h2 class="section-title" id="feed-title">Заметки</h2>
				</div>
				<div class="panel empty">
					<p>Заметки, закрепы, чек-лист и файлы появятся на шаге 3.3.</p>
				</div>
			</section>

		</div>
	</div>
</main>

<aside class="side" aria-label="Подзадачи">
	<div class="side__scroll">
		<section class="block" aria-labelledby="sub-title">
			<div class="block__head">
				<h2 class="section-title" id="sub-title">Подзадачи <span class="count" data-subs-count><?php echo count( $office_children ); ?></span></h2>
				<span class="block__meta" data-subs-meta><?php echo $office_done ? esc_html( office_count( $office_done, 'готова', 'готовы', 'готовы' ) ) : ''; ?></span>
			</div>
			<ul class="tree tree--flat" data-list data-parent="<?php echo (int) $office_id; ?>">
				<?php
				foreach ( $office_children as $office_child ) {
					office_tree_row( $office_child, false );
				}
				?>
			</ul>
			<form class="add-row" data-add data-parent="<?php echo (int) $office_id; ?>">
				<?php echo office_icon( 'plus', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
				<input type="text" name="title" maxlength="255" autocomplete="off" placeholder="Новая подзадача" aria-label="Новая подзадача">
				<span class="add-row__hint">Enter</span>
			</form>
		</section>
	</div>
</aside>

<dialog class="dialog" data-move-dialog aria-labelledby="move-title">
	<form class="dialog__form" method="dialog">
		<div class="dialog__body">
			<h2 class="dialog__title" id="move-title">Переместить «<?php echo esc_html( $office_task['title'] ); ?>»</h2>
			<label class="field">
				<span class="field__label">Проект</span>
				<select class="input" name="project" data-move-project>
					<?php foreach ( Office\Core\Projects::visible( get_current_user_id() ) as $office_p ) : ?>
						<option value="<?php echo (int) $office_p['id']; ?>"<?php selected( $office_p['id'], $office_project['id'] ); ?>><?php echo esc_html( $office_p['title'] ); ?></option>
					<?php endforeach; ?>
				</select>
			</label>
			<fieldset class="field">
				<legend class="field__label">Куда</legend>
				<div class="dest" data-move-list role="radiogroup" aria-label="Куда перенести"></div>
			</fieldset>
			<p class="form-msg" role="alert" hidden data-form-msg></p>
		</div>
		<div class="dialog__foot">
			<button class="btn btn--ghost" type="button" data-dialog-close>Отменить</button>
			<button class="btn btn--primary" type="submit" value="move">Переместить</button>
		</div>
	</form>
</dialog>

<template data-row-template><?php office_tree_row( office_blank_node( $office_task['depth'] + 1 ), false ); ?></template>
<?php
office_status_menu();
