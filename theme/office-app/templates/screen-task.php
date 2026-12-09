<?php
/**
 * Задача по макету `task.*` (шаг 10.4): путь с кнопками «Настройки» (окно: метка, срок, оценка, «Клиентам», блоки) и «Свернуть
 * колонку», заголовок со статусом, «Фокус», «…» и «Новый пост» (с версии 1.78 плашки свойств нет, № 578), вкладки «Посты»,
 * «Обсуждение» (если включено в проекте; справа от постов — липкая колонка «Заметки проекта», шаг 3б; до 1100 px ещё «Календарь», «Чек-лист», «Подзадачи» — туда переезжает правая колонка) и ссылка
 * «Доска промтов» у задачи с доской. Правая колонка: «Сегодня», «В календаре», «План и факт», чек-лист проекта, подзадачи,
 * «Карта зависимостей» (два последних — если включены в настройках проекта, № 579).
 * В той же плашке слева вкладки проекта (общий office_project_tab_links, шаг К2, № 885–886), затем разделитель и вкладки задачи; «Задачи» отмечена как раздел задачи.
 * Меню «Импорт и экспорт» стоит в строке .navg__f каждой вкладки (посты, обсуждение, файлы).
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
$office_task_menu = $args['data']['task_menu'];
$office_switch    = Office\Core\Projects::visible( get_current_user_id() );
$office_trail    = array_merge( array( $office_id ), array_column( $office_path, 'id' ) );
// Меню задач стоит у направления; у неявного «Общее» его в пути нет, тогда у проекта (№ 719).
$office_menu_at  = in_array( 1, array_map( 'intval', array_column( $office_path, 'depth' ) ), true ) ? 1 : 0;
$office_shown    = count( array_filter( $office_notes, static fn( $n ) => ! empty( $n['client_visible'] ) ) );
// «Обсуждения» включаются в настройках проекта (по умолчанию выключены, DECISIONS № 882): выключенные скрывают вкладку и блок.
$office_talk_on  = Office\Core\Projects::tab_on( (int) $office_project['id'], 'talk' );
$office_thread   = $office_talk_on ? Office\Core\Comments::for_node( $office_id, get_current_user_id() ) : array( 'items' => array(), 'unread' => 0 );
$office_unread   = (int) $office_thread['unread'];
$office_own      = array_values( array_filter( $office_lists, static fn( $l ) => (int) ( $l['task_id'] ?? 0 ) === $office_id ) );
$office_ck_all   = array_sum( array_map( static fn( $l ) => count( $l['items'] ), $office_own ) );
$office_ck_done  = array_sum( array_map( static fn( $l ) => count( array_filter( $l['items'], static fn( $i ) => $i['done'] ) ), $office_own ) );
$office_plan     = $args['data']['plan'];
$office_fact     = $args['data']['fact'];
$office_links    = $args['data']['links'];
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
<main class="main" id="main" data-task="<?php echo (int) $office_id; ?>" data-project="<?php echo (int) $office_project['id']; ?>" data-parent="<?php echo (int) $office_parent['id']; ?>"<?php echo ! empty( $office_task['client_closed'] ) ? ' data-client-closed' : ''; ?> data-back="<?php echo esc_url( $office_parent['url'] ); ?>">

			<?php
			office_mbar( true, 'Настройки задачи' );
			$office_chev      = office_icon( 'chev-down', 'icon--sm icon--chev' );
			$office_overdue   = $office_due && $office_due < $office_plan['today'] && 'done' !== $office_status;
			$office_est_label = $office_estimate ? office_minutes_label( $office_estimate ) : 'Нет';
			?>
			<div class="pathbar">
				<nav aria-label="Путь">
					<ol class="crumbs">
						<li>
							<a href="<?php echo esc_url( home_url( '/projects/' ) ); ?>">Проекты</a>
							<?php if ( count( $office_switch ) > 1 ) : ?>
								<?php office_crumb_menu( array( array( 'title' => '', 'items' => array_map( static fn( $p ) => $p + array( 'dot' => $p['color'] ?? 'none' ), $office_switch ) ) ), array( (int) $office_project['id'] ), 'Переключить проект', 'Другие проекты' ); ?>
							<?php endif; ?>
						</li>
						<?php foreach ( $office_path as $office_a ) : ?>
							<li>
								<a href="<?php echo esc_url( $office_a['url'] ); ?>"><?php echo esc_html( $office_a['title'] ); ?></a>
								<?php if ( $office_menu_at === (int) $office_a['depth'] && $office_task_menu ) : ?>
									<?php office_crumb_menu( $office_task_menu, $office_trail, 'Задачи проекта «' . $office_project['title'] . '»', 'Задачи проекта' ); ?>
								<?php endif; ?>
							</li>
						<?php endforeach; ?>
					</ol>
				</nav>
				<?php office_path_actions( 'Настройки задачи' ); ?>
			</div>

			<header class="ttl">
				<h1 class="page-title" data-edit-title data-node="<?php echo (int) $office_id; ?>"><?php echo esc_html( $office_task['title'] ); ?></h1>
				<details class="menu" data-chip-menu="status">
					<summary class="chip chip--st" aria-label="<?php echo esc_attr( 'Статус: ' . OFFICE_APP_STATUSES[ $office_status ] . '. Изменить' ); ?>"><span class="st-dot" data-status="<?php echo esc_attr( $office_status ); ?>"></span><span data-chip-label><?php echo esc_html( OFFICE_APP_STATUSES[ $office_status ] ); ?></span><?php echo $office_chev; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></summary>
					<div class="menu__list">
						<?php foreach ( OFFICE_APP_STATUSES as $office_key => $office_label ) : ?>
							<button class="menu__item" type="button" data-set-status="<?php echo esc_attr( $office_key ); ?>"<?php echo $office_key === $office_status ? ' aria-current="true"' : ''; ?>><span class="st-dot" data-status="<?php echo esc_attr( $office_key ); ?>"></span><?php echo esc_html( $office_label ); ?><?php echo office_icon( 'check', 'icon--current' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
						<?php endforeach; ?>
					</div>
				</details>
				<details class="menu" data-chip-menu="flag">
					<summary class="chip chip--st chip--flag" data-flag="<?php echo esc_attr( $office_flag ); ?>" aria-label="<?php echo esc_attr( 'Метка: ' . OFFICE_APP_FLAGS[ $office_flag ] . '. Изменить' ); ?>"><span class="flag-dot" aria-hidden="true"></span><span data-chip-label><?php echo esc_html( OFFICE_APP_FLAGS[ $office_flag ] ); ?></span><?php echo $office_chev; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></summary>
					<div class="menu__list">
						<?php foreach ( OFFICE_APP_FLAGS as $office_key => $office_label ) : ?>
							<button class="menu__item" type="button" data-set-flag="<?php echo esc_attr( $office_key ); ?>"<?php echo $office_key === $office_flag ? ' aria-current="true"' : ''; ?>><?php echo esc_html( $office_label ); ?><?php echo office_icon( 'check', 'icon--current' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
						<?php endforeach; ?>
					</div>
				</details>
				<button class="chip chip--st ttl__archive" type="button" data-task-archive><?php echo office_icon( 'archive', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Отправить в архив</button>
				<div class="ttl__a">
					<button class="btn btn--line" type="button" data-focus-start="25" data-focus-go><?php echo office_icon( 'play', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Фокус</button>
					<button class="btn btn--line btn--dur" type="button" data-focus-dur aria-haspopup="menu" aria-expanded="false" aria-label="Длительность фокуса: 25 минут" title="Длительность: 25 минут"><?php echo office_icon( 'timer', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?><span data-focus-min>25 мин</span></button>
					<button class="btn btn--ink" type="button" data-note-new><?php echo office_icon( 'plus', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Новый пост</button>
				</div>
			</header>

			<div class="navg navg--ptabs" role="group" aria-label="Разделы проекта и задачи">
				<div class="navg__top">
					<div class="navg__t" role="group" aria-label="Разделы проекта и задачи" data-task-tabs>
						<?php
						// «Посты задачи» стоят на месте вкладки «Задачи» (К2, № 887; файлы задачи отдельной вкладки не имеют, «Файлы» проекта — общая вкладка проекта); остальные вкладки проекта — ссылки на тех же местах, что в проекте.
						ob_start();
						?>
						<button class="navg__a" type="button" data-v="posts" aria-current="true"><?php echo office_icon( 'note' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Посты задачи<em data-tab-count="posts"><?php echo (int) count( $office_notes ); ?></em></button>
						<?php
						$office_posts_tab = ob_get_clean();
						office_project_tab_links( office_project_tabs( $office_project ), '', 'page', true, array( 'tasks' => $office_posts_tab ) );
						?>
						<span class="navg__sep<?php echo $office_talk_on ? ' navg__sep--on' : ''; ?>" role="separator" aria-orientation="vertical"></span>
						<?php if ( $office_talk_on ) : ?>
						<button class="navg__a" type="button" data-v="talk"><?php echo office_icon( 'message' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Обсуждение<em data-tab-count="talk"><?php echo (int) count( $office_thread['items'] ); ?></em><span class="newc" data-talk-pill title="<?php echo esc_attr( 'Новых комментариев: ' . $office_unread ); ?>"<?php echo $office_unread ? '' : ' hidden'; ?>><?php echo office_icon( 'message' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?><?php echo esc_html( $office_unread . ' ' . ( 1 === $office_unread % 10 && 11 !== $office_unread % 100 ? 'новый' : 'новых' ) ); ?></span></button>
						<?php endif; ?>
						<button class="navg__a tab-side" type="button" data-v="cal"><?php echo office_icon( 'calendar' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Календарь</button>
						<button class="navg__a tab-side" type="button" data-v="check"><?php echo office_icon( 'checks' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Чек-лист<em data-tab-count="check"<?php echo $office_ck_all ? '' : ' hidden'; ?>><?php echo (int) $office_ck_done . '/' . (int) $office_ck_all; ?></em></button>
						<button class="navg__a tab-side" type="button" data-v="subs"><?php echo office_icon( 'subs' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Подзадачи<em data-tab-count="subs"<?php echo $office_children ? '' : ' hidden'; ?>><?php echo (int) $office_done . '/' . (int) count( $office_children ); ?></em></button>
					</div>
				</div>
				<div class="navg__f" data-pane="posts">
					<?php if ( $office_talk_on ) : ?>
					<div class="chips" role="group" aria-label="Показать посты" data-post-filters>
						<button class="chip" type="button" data-post-filter="all" aria-pressed="true">Все посты</button>
						<button class="chip" type="button" data-post-filter="cl" aria-pressed="false">Для клиентов</button>
						<button class="chip" type="button" data-post-filter="me" aria-pressed="false">Только для меня</button>
					</div>
					<?php endif; ?>
					<button class="sbtn sbtn--fold" type="button" data-notes-fold aria-expanded="false" aria-controls="task-feed"<?php echo $office_notes ? '' : ' hidden'; ?>><svg class="icon icon--sm" aria-hidden="true" focusable="false"><use href="#i-chev-down"/></svg><span data-fold-text>Развернуть посты</span></button>
					<div class="navg__r">
						<?php office_io_button( 'task', $office_id ); ?>
					</div>
				</div>
				<?php if ( $office_talk_on ) : ?>
				<div class="navg__f" data-pane="talk">
					<span class="navg__l" data-talk-label><?php echo esc_html( $office_unread ? 'Новых: ' . $office_unread : 'Новых нет' ); ?></span>
					<div class="navg__r">
						<button class="sbtn" type="button" data-talk-jump<?php echo $office_unread ? '' : ' hidden'; ?>><?php echo office_icon( 'chev-down', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>К новым</button>
						<?php office_io_button( 'task', $office_id ); ?>
					</div>
				</div>
				<?php endif; ?>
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

			<div class="tbody">
				<div class="tbody__m">
					<section class="tfeed" id="task-feed" data-pane="posts" data-notes-feed aria-label="Посты"<?php echo Office\Core\Projects::client_count( (int) $office_project['id'] ) ? ' data-has-clients' : ''; ?>>
						<?php
						foreach ( $office_notes as $office_n ) {
							office_note_article( $office_n );
						}
						?>
						<p class="tfeed__e" data-notes-empty<?php echo $office_notes ? ' hidden' : ''; ?>>Постов пока нет. Первый пост — кнопка «Новый пост» справа от названия.</p>
						<p class="tfeed__e" data-notes-none hidden>В этом фильтре постов нет.</p>
					</section>
					<div class="tfeed__add" data-pane="posts">
						<button class="btn btn--ink" type="button" data-note-new><?php echo office_icon( 'plus', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Добавить пост</button>
					</div>

					<?php if ( $office_talk_on ) : ?>
					<?php office_comments_block( $office_id, true, true ); ?>
					<?php endif; ?>

				</div>
				<aside class="tnotes" data-pane="posts" data-pn-scroll aria-label="Навигация по постам и заметки проекта">
					<section class="pn pn--posts" aria-labelledby="pnp-title">
						<div class="dir__h">
							<div class="dir__t">
								<h2 class="dir__n" id="pnp-title">Посты задачи</h2>
							</div>
							<button class="icon-btn icon-btn--sm" type="button" data-note-new aria-label="Новый пост" title="Новый пост"><?php echo office_icon( 'plus', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
						</div>
						<div class="pn__b">
							<nav class="pn__nav pn__nav--posts" data-pnp-nav aria-label="Навигатор по постам задачи" hidden></nav>
							<div class="pn__e" data-pnp-empty<?php echo $office_notes ? ' hidden' : ''; ?>>
								<p>Постов пока нет.</p>
							</div>
						</div>
					</section>
					<?php office_project_notes( (int) $office_project['id'], true ); ?>
				</aside>
			</div>

			<dialog class="dialog dialog--set" id="item-settings" data-tsettings aria-labelledby="item-settings-title">
				<div class="dialog__form">
					<div class="dialog__body">
						<h2 class="dialog__title" id="item-settings-title">Настройки <?php echo esc_html( 'подзадачей' === $office_kind ? 'подзадачи' : 'задачи' ); ?></h2>
						<div class="sets">
							<div class="prop prop--mob">
								<span class="prop__l">Статус</span>
								<details class="menu" data-chip-menu="status">
									<summary class="prop__v prop__v--w" style="--w:152px" aria-label="<?php echo esc_attr( 'Статус: ' . OFFICE_APP_STATUSES[ $office_status ] . '. Изменить' ); ?>"><span class="st-dot" data-status="<?php echo esc_attr( $office_status ); ?>"></span><span class="prop__t" data-chip-label><?php echo esc_html( OFFICE_APP_STATUSES[ $office_status ] ); ?></span><?php echo $office_chev; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></summary>
									<div class="menu__list">
										<?php foreach ( OFFICE_APP_STATUSES as $office_key => $office_label ) : ?>
											<button class="menu__item" type="button" data-set-status="<?php echo esc_attr( $office_key ); ?>"<?php echo $office_key === $office_status ? ' aria-current="true"' : ''; ?>><span class="st-dot" data-status="<?php echo esc_attr( $office_key ); ?>"></span><?php echo esc_html( $office_label ); ?><?php echo office_icon( 'check', 'icon--current' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
										<?php endforeach; ?>
									</div>
								</details>
							</div>
							<div class="prop prop--mob">
								<span class="prop__l">Метка</span>
								<details class="menu" data-chip-menu="flag">
									<summary class="prop__v prop__v--w" style="--w:152px" data-flag="<?php echo esc_attr( $office_flag ); ?>" aria-label="<?php echo esc_attr( 'Метка: ' . OFFICE_APP_FLAGS[ $office_flag ] . '. Изменить' ); ?>"><span class="flag-dot" aria-hidden="true"></span><span class="prop__t" data-chip-label><?php echo esc_html( OFFICE_APP_FLAGS[ $office_flag ] ); ?></span><?php echo $office_chev; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></summary>
									<div class="menu__list">
										<?php foreach ( OFFICE_APP_FLAGS as $office_key => $office_label ) : ?>
											<button class="menu__item" type="button" data-set-flag="<?php echo esc_attr( $office_key ); ?>"<?php echo $office_key === $office_flag ? ' aria-current="true"' : ''; ?>><?php echo esc_html( $office_label ); ?><?php echo office_icon( 'check', 'icon--current' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
										<?php endforeach; ?>
									</div>
								</details>
							</div>
							<div class="prop">
								<span class="prop__l">Срок</span>
								<details class="menu" data-due-menu>
									<summary class="prop__v prop__v--w" style="--w:132px" aria-label="<?php echo esc_attr( 'Срок: ' . ( $office_due ? office_day_label( $office_due ) : 'не задан' ) . '. Изменить' ); ?>"<?php echo $office_overdue ? ' data-overdue' : ''; ?>><?php echo office_icon( 'clock', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?><span class="prop__t" data-chip-label><?php echo esc_html( $office_due ? office_day_label( $office_due ) : 'Не задан' ); ?></span><?php echo $office_chev; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></summary>
									<form class="menu__list menu__list--form" aria-label="Срок задачи" novalidate>
										<label class="field"><span class="field__label">Срок</span><input class="input" type="date" name="due_on" value="<?php echo esc_attr( $office_due ); ?>"></label>
										<p class="form-msg" role="alert" hidden data-form-msg></p>
										<div class="menu__actions">
											<button class="btn btn--ghost" type="button" data-due-clear<?php echo $office_due ? '' : ' hidden'; ?>>Убрать срок</button>
											<button class="btn btn--ink" type="submit">Сохранить</button>
										</div>
									</form>
								</details>
							</div>
							<div class="prop">
								<span class="prop__l">Оценка</span>
								<details class="menu" data-estimate-menu data-estimate="<?php echo (int) $office_estimate; ?>">
									<summary class="prop__v prop__v--w" style="--w:112px" aria-label="<?php echo esc_attr( 'Оценка: ' . ( $office_estimate ? office_minutes_label( $office_estimate ) : 'не задана' ) . '. Изменить' ); ?>"><?php echo office_icon( 'hourglass', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?><span class="prop__t" data-chip-label><?php echo esc_html( $office_est_label ); ?></span><?php echo $office_chev; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></summary>
									<div class="menu__list" role="group" aria-label="Оценка времени на задачу">
										<?php foreach ( $office_presets as $office_min => $office_label ) : ?>
											<button class="menu__item" type="button" data-set-estimate="<?php echo (int) $office_min; ?>"<?php echo $office_min === $office_estimate ? ' aria-current="true"' : ''; ?>><?php echo esc_html( $office_label ); ?><?php echo office_icon( 'check', 'icon--current' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
										<?php endforeach; ?>
										<button class="menu__item" type="button" data-estimate-own>Другая…</button>
										<button class="menu__item menu__item--gap" type="button" data-set-estimate="0"<?php echo $office_estimate ? '' : ' aria-current="true"'; ?>>Без оценки<?php echo office_icon( 'check', 'icon--current' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
									</div>
								</details>
							</div>
							<div class="prop">
								<span class="prop__l">Клиентам</span>
								<button class="swt swt--v swt--w" style="--w:140px" type="button" role="switch" aria-checked="<?php echo $office_task['client_hidden'] ? 'false' : 'true'; ?>" data-task-hide="<?php echo $office_task['client_hidden'] ? '0' : '1'; ?>"<?php echo ! empty( $office_task['client_closed'] ) && ! $office_task['client_hidden'] ? ' disabled title="Скрыта через направление"' : ''; ?>><i></i><span><?php echo $office_task['client_hidden'] ? 'Скрыта' : ( ! empty( $office_task['client_closed'] ) ? 'Скрыта: направление' : 'Показана' ); ?></span></button>
							</div>
						</div>
						<fieldset class="sets__blocks sets__acts">
							<legend class="sets__h">Действия</legend>
							<button class="menu__item" type="button" data-task-links data-side-block="links"<?php echo office_block_on( $office_project, 'links' ) ? '' : ' hidden'; ?>><?php echo office_icon( 'link' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Зависимости…</button>
							<button class="menu__item" type="button" data-task-move><?php echo office_icon( 'move' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Переместить</button>
							<button class="menu__item menu__item--gap menu__item--danger" type="button" data-task-archive><?php echo office_icon( 'archive' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Отправить в архив</button>
						</fieldset>
						<p class="sets__note sets__dates" data-when-menu>Создана <b><?php echo esc_html( office_when( $office_task['created_at'] ) ); ?></b> · Изменена <b data-when-changed><?php echo esc_html( office_when( $office_task['updated_at'] ) ); ?></b></p>
						<?php office_block_switches( $office_project, array( 'fact', 'links' ), 'Общие для всех задач проекта «' . $office_project['title'] . '»; там же, в настройках проекта, — «Сбор материалов» и «Оплаты по этапам». Клиенты эти блоки не видят.' ); ?>
					</div>
					<div class="dialog__foot"><button class="btn btn--ink" type="button" data-settings-close>Готово</button></div>
				</div>
			</dialog>
</main>

<?php office_rcol_start( 'Сегодня, заметки, календарь, план и факт, чек-лист проекта, подзадачи и зависимости', ! empty( $office_task['client_closed'] ) ? ' data-client-closed' : '' ); ?>

		<?php office_today_block( 'task' ); ?>
		<?php office_general_list_slot( 'rcol' ); ?>
		<section class="block block--col cal" data-pane="cal" data-cal-line data-plan="<?php echo esc_attr( (string) wp_json_encode( $office_plan ) ); ?>" aria-labelledby="cal-title">
			<div class="block__head">
				<h2 class="section-title" id="cal-title">В календаре</h2>
			</div>
			<div class="cal__l" data-cal-list></div>
			<p class="cal__s" data-cal-sum hidden></p>
			<button class="addb" type="button" data-cal-add><?php echo office_icon( 'plus', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Запланировать</button>
		</section>
		<section class="block block--col fact" data-pane="cal" data-side-block="fact"<?php echo office_block_on( $office_project, 'fact' ) ? '' : ' hidden'; ?> data-fact="<?php echo esc_attr( (string) wp_json_encode( $office_fact ) ); ?>" aria-labelledby="fact-title">
			<div class="block__head">
				<h2 class="section-title" id="fact-title">План и факт</h2>
			</div>
			<dl class="fact__sum">
				<div>
					<dt>Оценка</dt>
					<dd data-fact-estimate<?php echo $office_estimate ? '' : ' data-none'; ?>><?php echo esc_html( $office_estimate ? office_minutes_label( $office_estimate ) : 'нет' ); ?></dd>
				</div>
				<div>
					<dt>По фокус-сессиям</dt>
					<dd data-fact-total<?php echo $office_fact['total_min'] ? '' : ' data-none'; ?>><?php echo esc_html( $office_fact['total_min'] ? office_minutes_label( $office_fact['total_min'] ) : '0 мин' ); ?></dd>
				</div>
			</dl>
			<details class="fact__more" data-fact-more<?php echo $office_fact['count'] ? '' : ' hidden'; ?>>
				<summary><?php echo office_icon( 'chev-down', 'icon--sm icon--chev' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?><span data-fact-count><?php echo esc_html( office_count( $office_fact['count'], 'сессия', 'сессии', 'сессий' ) ); ?></span></summary>
				<ul class="fact__list" data-fact-list></ul>
				<p class="fact__note" data-fact-note hidden></p>
			</details>
			<p class="fact__note" data-fact-empty<?php echo $office_fact['count'] ? ' hidden' : ''; ?>>Сессий пока нет. Время запишется само, когда закончится или будет остановлена фокус-сессия над этой задачей: кнопка «Фокус» рядом с названием.</p>
		</section>
		<?php office_checklist_panel( $office_lists, $office_id ); ?>

		<section class="block block--col" data-pane="subs" data-subtasks aria-labelledby="sub-title">
			<div class="block__head">
				<h2 class="section-title" id="sub-title">Подзадачи</h2>
				<span class="block__meta" data-subs-meta><?php echo $office_children ? esc_html( $office_done . ' из ' . count( $office_children ) ) : ''; ?></span>
			</div>
			<ul class="subs" data-list data-parent="<?php echo (int) $office_id; ?>">
				<?php
				foreach ( $office_children as $office_child ) {
					office_sub_row( $office_child );
				}
				?>
			</ul>
			<form class="addf" data-add data-parent="<?php echo (int) $office_id; ?>">
				<?php echo office_icon( 'plus', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
				<input type="text" name="title" maxlength="255" autocomplete="off" placeholder="Новая подзадача" aria-label="Новая подзадача">
				<kbd>Enter</kbd>
			</form>
		</section>
		<section class="block block--col links" data-pane="subs" data-side-block="links"<?php echo office_block_on( $office_project, 'links' ) ? '' : ' hidden'; ?> data-links="<?php echo esc_attr( (string) wp_json_encode( $office_links ) ); ?>" data-title="<?php echo esc_attr( $office_task['title'] ); ?>" data-status="<?php echo esc_attr( $office_status ); ?>" data-project="<?php echo (int) $office_project['id']; ?>" aria-labelledby="links-title">
			<div class="block__head">
				<h2 class="section-title" id="links-title">Карта зависимостей</h2>
				<span class="block__meta" data-links-meta></span>
				<button class="icon-btn icon-btn--sm" type="button" data-links-open aria-label="Изменить зависимости" title="Зависимости"><?php echo office_icon( 'plus', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
			</div>
			<p class="block-empty" data-links-empty>Связей нет. Если эту задачу нельзя начать раньше другой или после неё что-то ждёт, добавь связь кнопкой «+» или через «Настройки» → «Действия» → «Зависимости…».</p>
			<div class="links__map" data-links-map hidden>
				<section class="links__col" aria-labelledby="links-before-title">
					<h3 class="links__label" id="links-before-title">До задачи</h3>
					<ul class="links__list" data-links-before></ul>
				</section>
				<?php echo office_icon( 'chev-right', 'icon--sm links__arrow' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
				<section class="links__col" aria-labelledby="links-now-title">
					<h3 class="links__label" id="links-now-title">Текущая задача</h3>
					<div class="dep dep--now" data-links-now></div>
				</section>
				<?php echo office_icon( 'chev-right', 'icon--sm links__arrow' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
				<section class="links__col" aria-labelledby="links-after-title">
					<h3 class="links__label" id="links-after-title">Дальше</h3>
					<ul class="links__list" data-links-after></ul>
				</section>
			</div>
		</section>

<?php office_rcol_end( true ); ?>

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
			<button class="btn btn--ink" type="submit" value="move">Переместить</button>
		</div>
	</form>
</dialog>

<template data-note-template><?php office_note_article( office_blank_note() ); ?></template>
<?php office_checklist_templates(); ?>
<template data-row-template><?php office_sub_row( office_blank_node( $office_task['depth'] + 1 ) ); ?></template>
<?php
office_status_menu();
