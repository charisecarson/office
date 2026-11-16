<?php
/**
 * Задача: путь, название, статус, метка, срок, оценка, строка «В календаре», перенос, архив, закрепы, заметки, чек-листы,
 * подзадачи и файлы.
 * У задачи с доской промтов — вкладки «Задача» и «Доска промтов».
 * «Скопировать как Markdown» и импорт — обмен с чатом.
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
$office_notes    = $args['data']['notes'];
$office_lists    = $args['data']['checklists'];
$office_files    = $args['data']['files'];
$office_siblings = $args['data']['siblings'];
$office_trail    = array_merge( array( $office_id ), array_column( $office_path, 'id' ) );
$office_pins     = array_values( array_filter( $office_notes, static fn( $n ) => $n['pinned'] ) );
$office_plan     = $args['data']['plan'];
$office_due      = (string) ( $office_task['due_on'] ?? '' );
$office_estimate = (int) ( $office_task['estimate_min'] ?? 0 );
$office_presets  = array(
	15  => '15 минут',
	30  => '30 минут',
	60  => '1 час',
	120 => '2 часа',
	240 => '4 часа',
	480 => 'День (8 часов)',
);
?>
<main class="main main--side main--soft" id="main" data-task="<?php echo (int) $office_id; ?>" data-project="<?php echo (int) $office_project['id']; ?>" data-parent="<?php echo (int) $office_parent['id']; ?>"<?php echo ! empty( $office_task['client_closed'] ) ? ' data-client-closed' : ''; ?> data-back="<?php echo esc_url( $office_parent['url'] ); ?>">
	<div class="page">
		<div class="page__main">

			<header class="page-head">
				<div class="page-head__top">
					<?php echo office_nav_toggle(); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
					<nav aria-label="Путь">
						<ol class="crumbs">
							<?php foreach ( $office_path as $office_a ) : ?>
								<li>
									<a href="<?php echo esc_url( $office_a['url'] ); ?>"><?php echo esc_html( $office_a['title'] ); ?></a>
									<?php if ( 1 === $office_a['depth'] && $office_siblings ) : ?>
										<details class="menu crumbs__menu" data-crumb-menu>
											<summary class="icon-btn icon-btn--sm" aria-label="<?php echo esc_attr( 'Задачи направления «' . $office_a['title'] . '»' ); ?>" title="Задачи направления"><?php echo office_icon( 'chev-down', 'icon--sm icon--chev' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></summary>
											<div class="menu__list crumbs__list">
												<?php foreach ( $office_siblings as $office_s ) : ?>
													<a class="menu__item" href="<?php echo esc_url( $office_s['url'] ); ?>"<?php echo in_array( $office_s['id'], $office_trail, true ) ? ' aria-current="true"' : ''; ?>><span class="st-dot" data-status="<?php echo esc_attr( $office_s['status'] ); ?>"></span><span class="crumbs__title"><?php echo esc_html( $office_s['title'] ); ?></span><?php echo office_icon( 'check', 'icon--current' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></a>
												<?php endforeach; ?>
											</div>
										</details>
									<?php endif; ?>
								</li>
							<?php endforeach; ?>
						</ol>
					</nav>
					<div class="page-head__actions">
						<?php office_export_menu( $office_id ); ?>
						<details class="menu menu--end">
							<summary class="icon-btn" aria-label="<?php echo esc_attr( 'Действия с ' . $office_kind ); ?>" title="<?php echo esc_attr( 'Действия с ' . $office_kind ); ?>"><?php echo office_icon( 'more' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></summary>
							<div class="menu__list">
								<button class="menu__item" type="button" data-import><?php echo office_icon( 'import' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Импорт из Markdown</button>
								<?php if ( $office_task['has_board'] ) : ?>
									<button class="menu__item" type="button" data-board-remove><?php echo office_icon( 'prompt' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Убрать доску промтов</button>
								<?php else : ?>
									<button class="menu__item" type="button" data-board-add><?php echo office_icon( 'prompt' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Добавить доску промтов</button>
								<?php endif; ?>
								<?php if ( $office_task['client_hidden'] ) : ?>
									<button class="menu__item" type="button" data-task-hide="0"><?php echo office_icon( 'eye' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Показать клиентам</button>
								<?php else : ?>
									<button class="menu__item" type="button" data-task-hide="1"><?php echo office_icon( 'eye-off' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Скрыть от клиентов</button>
								<?php endif; ?>
								<button class="menu__item" type="button" data-task-move><?php echo office_icon( 'move' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Переместить</button>
								<button class="menu__item menu__item--gap" type="button" data-task-archive><?php echo office_icon( 'archive' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Отправить в архив</button>
							</div>
						</details>
					</div>
				</div>

				<div class="page-head__title-row">
					<h1 class="page-title" data-edit-title data-node="<?php echo (int) $office_id; ?>"><?php echo esc_html( $office_task['title'] ); ?></h1>
				</div>

				<div class="page-head__pills">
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
					<details class="menu">
						<summary class="chip" aria-label="Фокус-сессия: выбрать длину"><?php echo office_icon( 'timer', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Фокус<?php echo office_icon( 'chev-down', 'icon--sm icon--chev' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></summary>
						<div class="menu__list" role="group" aria-label="Длина фокус-сессии">
							<?php for ( $office_min = 5; $office_min <= 45; $office_min += 5 ) : ?>
								<button class="menu__item" type="button" data-focus-start="<?php echo (int) $office_min; ?>"><?php echo (int) $office_min; ?> минут</button>
							<?php endfor; ?>
						</div>
					</details>
					<details class="menu" data-due-menu>
						<summary class="chip" aria-label="<?php echo esc_attr( 'Срок: ' . ( $office_due ? office_day_label( $office_due ) : 'не задан' ) . '. Изменить' ); ?>"<?php echo $office_due && $office_due < $office_plan['today'] && 'done' !== $office_status ? ' data-overdue' : ''; ?>><?php echo office_icon( 'calendar', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?><span data-chip-label><?php echo esc_html( $office_due ? 'Срок: ' . office_day_label( $office_due ) : 'Срок' ); ?></span><?php echo office_icon( 'chev-down', 'icon--sm icon--chev' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></summary>
						<form class="menu__list menu__list--form" aria-label="Срок задачи" novalidate>
							<label class="field"><span class="field__label">Срок</span><input class="input" type="date" name="due_on" value="<?php echo esc_attr( $office_due ); ?>"></label>
							<p class="form-msg" role="alert" hidden data-form-msg></p>
							<div class="menu__actions">
								<button class="btn btn--ghost" type="button" data-due-clear<?php echo $office_due ? '' : ' hidden'; ?>>Убрать срок</button>
								<button class="btn btn--primary" type="submit">Сохранить</button>
							</div>
						</form>
					</details>
					<details class="menu" data-estimate-menu data-estimate="<?php echo (int) $office_estimate; ?>">
						<summary class="chip" aria-label="<?php echo esc_attr( 'Оценка: ' . ( $office_estimate ? office_minutes_label( $office_estimate ) : 'не задана' ) . '. Изменить' ); ?>"><?php echo office_icon( 'hourglass', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?><span data-chip-label><?php echo esc_html( $office_estimate ? 'Оценка: ' . office_minutes_label( $office_estimate ) : 'Оценка' ); ?></span><?php echo office_icon( 'chev-down', 'icon--sm icon--chev' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></summary>
						<div class="menu__list" role="group" aria-label="Оценка времени на задачу">
							<?php foreach ( $office_presets as $office_min => $office_label ) : ?>
								<button class="menu__item" type="button" data-set-estimate="<?php echo (int) $office_min; ?>"<?php echo $office_min === $office_estimate ? ' aria-current="true"' : ''; ?>><?php echo esc_html( $office_label ); ?><?php echo office_icon( 'check', 'icon--current' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
							<?php endforeach; ?>
							<button class="menu__item" type="button" data-estimate-own>Другая…</button>
							<button class="menu__item menu__item--gap" type="button" data-set-estimate="0"<?php echo $office_estimate ? '' : ' aria-current="true"'; ?>>Без оценки<?php echo office_icon( 'check', 'icon--current' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
						</div>
					</details>
					<?php office_when_menu( $office_task['created_at'], $office_task['updated_at'], true ); ?>
				</div>

				<div class="cal-line" data-cal-line data-plan="<?php echo esc_attr( (string) wp_json_encode( $office_plan ) ); ?>">
					<span class="cal-line__label">В календаре:</span>
					<span class="cal-line__list" data-cal-list></span>
					<span class="cal-line__sum" data-cal-sum hidden></span>
					<button class="btn btn--soft btn--sm" type="button" data-cal-add><?php echo office_icon( 'plus', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Запланировать</button>
				</div>

				<?php if ( ! empty( $office_task['client_closed'] ) ) : ?>
					<?php
					$office_above = '';
					foreach ( $office_path as $office_a ) {
						if ( ! empty( $office_a['client_hidden'] ) ) {
							$office_above = (string) $office_a['title'];
							break;
						}
					}
					?>
					<p class="hide-note" data-hide-note><?php echo office_icon( 'eye-off', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Скрыта от клиентов<?php echo ! $office_task['client_hidden'] && '' !== $office_above ? esc_html( ' вместе с «' . $office_above . '»' ) : ''; ?>. Клиент не видит ни её, ни посты, ни чек-листы, ни файлы.</p>
				<?php endif; ?>

				<?php office_task_tabs( $office_task, 'task' ); ?>

			<section class="pins" aria-label="Закреплённые посты" data-pins<?php echo $office_pins ? '' : ' hidden'; ?>>
				<?php
				foreach ( $office_pins as $office_n ) {
					office_pin_item( $office_n );
				}
				?>
			</section>
			</header>

			<div class="tabs view-switch" role="radiogroup" aria-label="Блоки задачи" data-view-switch>
				<label class="tabs__item"><input class="sr" type="radio" name="view" value="notes" checked>Посты</label>
				<label class="tabs__item"><input class="sr" type="radio" name="view" value="checklist">Чек-лист</label>
				<label class="tabs__item"><input class="sr" type="radio" name="view" value="subtasks">Подзадачи</label>
				<label class="tabs__item"><input class="sr" type="radio" name="view" value="files">Файлы</label>
				<label class="tabs__item"><input class="sr" type="radio" name="view" value="talk">Обсуждение</label>
			</div>

			<section class="feed" data-block="notes" data-notes-feed aria-labelledby="feed-title"<?php echo Office\Core\Projects::client_count( (int) $office_project['id'] ) ? ' data-has-clients' : ''; ?>>
				<div class="feed__head">
					<h2 class="section-title" id="feed-title">Посты</h2>
					<div class="feed__actions">
						<a class="text-link" href="#" data-notes-last<?php echo $office_notes ? '' : ' hidden'; ?>><?php echo office_icon( 'arrow-down', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>К последнему посту</a>
						<button class="btn btn--soft" type="button" data-note-new-top><?php echo office_icon( 'plus', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Новый пост</button>
					</div>
				</div>
				<p class="feed__empty" data-notes-empty<?php echo $office_notes ? ' hidden' : ''; ?>>Постов пока нет.</p>
				<?php
				foreach ( $office_notes as $office_n ) {
					office_note_article( $office_n );
				}
				?>
				<button class="new-note" type="button" data-note-new><?php echo office_icon( 'plus' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Новый пост</button>
			</section>

			<?php office_comments_block( $office_id, true ); ?>

		</div>
	</div>
</main>

<aside class="side" aria-label="Чек-лист, подзадачи и файлы"<?php echo ! empty( $office_task['client_closed'] ) ? ' data-client-closed' : ''; ?>>
	<div class="side__scroll">

		<div data-checklists>
			<?php
			foreach ( $office_lists as $office_list ) {
				office_checklist_block( $office_list );
			}
			?>
		</div>
		<section class="block block--col block--empty" data-block="checklist" data-checklist-empty<?php echo $office_lists ? ' hidden' : ''; ?> aria-labelledby="cl-empty-title">
			<div class="block__head">
				<h2 class="section-title" id="cl-empty-title">Чек-лист</h2>
			</div>
			<div class="block-empty">
				<p>Чек-листа пока нет.</p>
				<button class="btn btn--raised" type="button" data-list-create><?php echo office_icon( 'plus' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Создать чек-лист</button>
			</div>
		</section>

		<section class="block block--col" data-block="subtasks" aria-labelledby="sub-title">
			<div class="block__head">
				<h2 class="section-title" id="sub-title">Подзадачи</h2>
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

		<section class="block block--col" data-block="files" data-files aria-labelledby="files-title">
			<div class="block__head">
				<h2 class="section-title" id="files-title">Файлы</h2>
			</div>
			<ul data-files-list>
				<?php
				foreach ( $office_files as $office_f ) {
					office_file_row( $office_f );
				}
				?>
			</ul>
			<div class="drop" data-drop>
				<?php echo office_icon( 'upload' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
				<span class="drop__text">Перетащи файлы сюда<small>до 20 МБ каждый</small></span>
				<button class="btn btn--raised" type="button" data-file-pick>Выбрать файлы</button>
				<input type="file" multiple hidden data-file-input>
			</div>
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

<template data-note-template><?php office_note_article( office_blank_note() ); ?></template>
<template data-pin-template><?php office_pin_item( office_blank_note() ); ?></template>
<template data-block-template>
<?php
office_checklist_block(
	array(
		'id'    => 0,
		'title' => '',
		'items' => array(),
	)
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
		'note_id'    => null,
		'note_title' => '',
	)
);
?>
</template>
<template data-file-template>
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
		'created_at' => null,
	)
);
?>
</template>
<template data-row-template><?php office_tree_row( office_blank_node( $office_task['depth'] + 1 ), false ); ?></template>
<?php
office_status_menu();
