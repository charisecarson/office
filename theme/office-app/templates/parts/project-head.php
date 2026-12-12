<?php
/**
 * Каркас экрана проекта: путь с кнопками «Настройки» и «Свернуть колонку», заголовок с правкой на месте и плашка навигации
 * (с версии 1.78 верхней плашки настроек нет: её поля — в окне «Настройки проекта», DECISIONS № 578).
 * Общий для задач, канбана, информации и страниц-инструментов (вкладки после «Информации», № 723–728); высоты плашки, пути,
 * заголовка и положение плашки навигации у вкладок одинаковы.
 * Строку фильтров выводит сам экран через $args['filters'], у «Информации» кнопку справа в заголовке — через $args['actions'],
 * у «Задач» переключатель «Карточки / Список» справа от закладок — через $args['view'].
 *
 * @package Office\App
 *
 * @var array{project:array<string,mixed>,tab:string,tasks:int,dirs:int,filters:callable,actions?:callable,view?:callable} $args Параметры.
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
$office_types     = Office\Core\Project_Types::all();
$office_type_id   = (int) ( $office_project['type_id'] ?? 0 );
$office_type_name = Office\Core\Project_Types::name( $office_type_id );
$office_main_tabs = office_project_main_tabs( $office_pid );
$office_tabs      = office_project_tabs( $office_project );
$office_tools     = Office\Core\Tools::for_project( $office_pid );
$office_hidden    = Office\Core\Tools::hidden_tabs( $office_pid );
// «Обсуждения» и «Файлы» включаются в настройках проекта (по умолчанию выключены, шаг К1, № 882); ряд вкладок собирает общий office_project_tabs().
$office_extra     = $office_project['tabs'] ?? array( 'talk' => false, 'files' => false );
$office_chev      = office_icon( 'chev-down', 'icon--sm icon--chev' );
// Быстрый переход к другому проекту: активные проекты в порядке списка «Проекты», архивные не показываются (№ 731).
$office_switch = Office\Core\Projects::visible( get_current_user_id() );
office_mbar( true, 'Настройки проекта' );
?>
<div class="pathbar">
	<nav aria-label="Путь">
		<ol class="crumbs">
			<li>
				<a href="<?php echo esc_url( home_url( '/projects/' ) ); ?>">Проекты</a>
				<?php if ( count( $office_switch ) > 1 ) : ?>
					<?php office_crumb_menu( array( array( 'title' => '', 'items' => array_map( static fn( $p ) => $p + array( 'dot' => $p['color'] ?? 'none' ), $office_switch ) ) ), array( $office_pid ), 'Переключить проект', 'Другие проекты' ); ?>
				<?php endif; ?>
			</li>
		</ol>
	</nav>
	<?php office_path_actions( 'Настройки проекта' ); ?>
</div>

<header class="ttl">
	<h1 class="page-title" data-edit-title data-node="<?php echo (int) $office_pid; ?>"><?php echo esc_html( $office_project['title'] ); ?></h1>
	<?php
	if ( isset( $args['actions'] ) ) {
		echo '<div class="ttl__a">';
		call_user_func( $args['actions'] );
		echo '</div>';
	}
	?>
</header>

<div class="navg navg--project<?php echo 'wall' === $args['tab'] || 'files' === $args['tab'] || str_starts_with( $args['tab'], 'tool:' ) ? ' navg--nocount' : ''; ?>" role="group" aria-label="Разделы и фильтры">
	<div class="navg__top">
		<nav class="navg__t" aria-label="Разделы проекта">
			<?php office_project_tab_links( $office_tabs, $args['tab'] ); ?>
			<button class="navg__add" type="button" data-add-tab aria-label="Добавить вкладку" title="Добавить вкладку"><?php echo office_icon( 'plus', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
		</nav>
		<?php if ( isset( $args['view'] ) ) : ?>
			<div class="navg__s"><?php call_user_func( $args['view'] ); ?></div>
		<?php endif; ?>
	</div>
	<div class="navg__f">
		<?php call_user_func( $args['filters'] ); ?>
	</div>
</div>

<dialog class="dialog dialog--set" id="item-settings" data-psettings aria-labelledby="item-settings-title">
	<div class="dialog__form">
		<div class="dialog__body">
			<h2 class="dialog__title" id="item-settings-title">Настройки проекта</h2>
			<div class="sets">
				<div class="prop">
					<span class="prop__l">Группа</span>
					<details class="menu" data-group-menu>
						<summary class="prop__v prop__v--w" style="--w:128px" aria-label="<?php echo esc_attr( 'Группа: ' . ( $office_group['name'] ?? 'без группы' ) . '. Изменить' ); ?>"><span class="prop__t" data-group-name><?php echo esc_html( $office_group['name'] ?? 'Без группы' ); ?></span><?php echo $office_chev; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></summary>
						<div class="menu__list">
							<?php foreach ( $office_groups as $office_g ) : ?>
								<button class="menu__item" type="button" data-group-id="<?php echo (int) $office_g['id']; ?>"<?php echo $office_g['id'] === $office_project['group_id'] ? ' aria-current="true"' : ''; ?>><?php echo esc_html( $office_g['name'] ); ?><?php echo office_icon( 'check', 'icon--current' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
							<?php endforeach; ?>
						</div>
					</details>
				</div>
				<div class="prop">
					<span class="prop__l">Тип</span>
					<details class="menu" data-type-menu>
						<summary class="prop__v prop__v--w" style="--w:140px"<?php echo '' !== $office_type_name ? ' data-type' : ''; ?> aria-label="<?php echo esc_attr( 'Тип проекта: ' . ( '' !== $office_type_name ? $office_type_name : 'не задан' ) . '. Изменить' ); ?>"><span class="prop__t" data-type-name><?php echo esc_html( '' !== $office_type_name ? $office_type_name : 'Тип не задан' ); ?></span><?php echo $office_chev; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></summary>
						<div class="menu__list">
							<button class="menu__item" type="button" data-type-id="0"<?php echo $office_type_id ? '' : ' aria-current="true"'; ?>>Без типа<?php echo office_icon( 'check', 'icon--current' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
							<?php foreach ( $office_types as $office_t ) : ?>
								<button class="menu__item" type="button" data-type-id="<?php echo (int) $office_t['id']; ?>"<?php echo $office_t['id'] === $office_type_id ? ' aria-current="true"' : ''; ?>><?php echo esc_html( $office_t['name'] ); ?><?php echo office_icon( 'check', 'icon--current' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
							<?php endforeach; ?>
							<?php if ( ! $office_types ) : ?>
								<p class="menu__note">Типов пока нет. Список — в настройках, раздел «Типы проектов».</p>
							<?php endif; ?>
						</div>
					</details>
				</div>
				<div class="prop">
					<span class="prop__l">Категория</span>
					<button class="prop__v prop__v--w" style="--w:140px" type="button" data-project-category="<?php echo (int) ( $office_project['category_id'] ?? 0 ); ?>" aria-label="Категория проекта. Изменить"><span class="prop__t" data-project-category-label><?php echo esc_html( '' !== $office_category ? $office_category : 'Без категории' ); ?></span><?php echo $office_chev; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
				</div>
				<div class="prop">
					<span class="prop__l">Срок</span>
					<button class="prop__v prop__v--w" style="--w:132px" type="button" data-project-due="<?php echo esc_attr( $office_due ); ?>" data-today="<?php echo esc_attr( wp_date( 'Y-m-d' ) ); ?>" aria-label="Срок проекта. Изменить"><?php echo office_icon( 'clock', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?><span class="prop__t" data-project-due-label><?php echo esc_html( $office_due ? office_day_label( $office_due ) : 'Не задан' ); ?></span><?php echo $office_chev; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
				</div>
				<div class="prop">
					<span class="prop__l">В календаре</span>
					<button class="swt swt--v swt--w" style="--w:170px" type="button" role="switch" aria-checked="<?php echo $office_off ? 'false' : 'true'; ?>" data-project-calendar="<?php echo $office_off ? '0' : '1'; ?>"><i></i><span data-project-calendar-label><?php echo $office_off ? 'Не показывать' : 'Показывать'; ?></span></button>
				</div>
			</div>
			<?php
			$office_default_tab_names = array(
				'tasks' => 'Задачи',
				'board' => 'Канбан',
				'wall'  => 'Информация',
				'files' => 'Файлы',
			);
			$office_files_title       = $office_tabs['files'][0] ?? 'Файлы';
			?>
			<fieldset class="sets__blocks" data-tabs-of="<?php echo (int) $office_pid; ?>">
				<legend class="sets__h">Основные вкладки<?php office_info_tip( 'tip-set-tabs', 'Выключенное прячется в проекте, данные не удаляются. Хотя бы одна вкладка должна остаться. Названия вкладок можно переименовать.' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></legend>
				<?php foreach ( $office_main_tabs as $office_k => $office_t ) : ?>
					<div class="sets__tmain">
						<label class="sets__ck"><input class="check" type="checkbox" data-set-tab="tab-<?php echo esc_attr( $office_k ); ?>" data-tab-key="<?php echo esc_attr( $office_k ); ?>" data-tab-title="<?php echo esc_attr( $office_t[0] ); ?>"<?php checked( ! in_array( $office_k, $office_hidden, true ) ); ?>><span data-tab-label="<?php echo esc_attr( $office_k ); ?>"><?php echo esc_html( $office_t[0] ); ?></span></label>
						<button class="sets__tbtn" type="button" data-rename-tab="<?php echo esc_attr( $office_k ); ?>" data-tab-default="<?php echo esc_attr( $office_default_tab_names[ $office_k ] ); ?>" data-tab-current="<?php echo esc_attr( $office_t[0] ); ?>" aria-label="<?php echo esc_attr( 'Переименовать вкладку «' . $office_t[0] . '»' ); ?>" title="Переименовать вкладку"><?php echo office_icon( 'pencil', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
					</div>
				<?php endforeach; ?>
				<label class="sets__ck"><input class="check" type="checkbox" data-set-ptab="talk"<?php checked( $office_extra['talk'] ); ?>><span>Обсуждения<?php office_info_tip( 'tip-set-talk', 'Обсуждение под задачами проекта: вкладка, счётчики новых комментариев и письма о них. Выключено для всех, и для клиентов тоже. Комментарии не удаляются.' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></span></label>
				<div class="sets__tmain">
					<label class="sets__ck"><input class="check" type="checkbox" data-set-ptab="files"<?php checked( $office_extra['files'] ); ?>><span><span data-tab-label="files"><?php echo esc_html( $office_files_title ); ?></span><?php office_info_tip( 'tip-set-files', 'Вкладка «Файлы» в проекте: все файлы проекта и его задач одним списком. Сами файлы не удаляются.' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></span></label>
					<button class="sets__tbtn" type="button" data-rename-tab="files" data-tab-default="Файлы" data-tab-current="<?php echo esc_attr( $office_files_title ); ?>" aria-label="<?php echo esc_attr( 'Переименовать вкладку «' . $office_files_title . '»' ); ?>" title="Переименовать вкладку"><?php echo office_icon( 'pencil', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
				</div>
			</fieldset>
			<fieldset class="sets__blocks" data-tools-of="<?php echo (int) $office_pid; ?>">
				<legend class="sets__h">Дополнительные вкладки<?php office_info_tip( 'tip-set-tools', 'Вкладки «Стена», «Путь к цели», «Трекер тренировок», «Маркетинг» и «Промты и концепты» можно добавлять с любым названием и значком. Клиенты их не видят. Удаление вкладки удаляет и все её данные.' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></legend>
				<div class="sets__tlist" data-tools-list>
					<?php foreach ( $office_tools as $office_tool ) : ?>
						<?php
						$office_ttype_map = array( 'wall' => 'Стена', 'goal-path' => 'Путь к цели', 'workouts' => 'Трекер тренировок', 'promo' => 'Маркетинг', 'concepts' => 'Промты и концепты' );
						$office_ttype     = $office_ttype_map[ $office_tool['type'] ?? '' ] ?? 'Вкладка';
						$office_turl  = home_url( '/project/' . $office_pid . '/tool/' . $office_tool['key'] . '/' );
						?>
						<div class="sets__trow" data-tool-row="<?php echo esc_attr( $office_tool['key'] ); ?>">
							<a class="sets__tlink" href="<?php echo esc_url( $office_turl ); ?>"><?php echo office_icon( $office_tool['icon'], 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?><span><?php echo esc_html( $office_tool['title'] ); ?></span></a>
							<span class="sets__ttype"><?php echo esc_html( $office_ttype ); ?></span>
							<button class="sets__tdel" type="button" data-delete-tool="<?php echo esc_attr( $office_tool['key'] ); ?>" data-tool-title="<?php echo esc_attr( $office_tool['title'] ); ?>" aria-label="<?php echo esc_attr( 'Удалить вкладку «' . $office_tool['title'] . '»' ); ?>" title="Удалить вкладку"><?php echo office_icon( 'trash', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
						</div>
					<?php endforeach; ?>
				</div>
				<p class="sets__note" data-tools-empty<?php echo $office_tools ? ' hidden' : ''; ?>>Дополнительных вкладок пока нет.</p>
				<button class="btn btn--soft btn--sm sets__tadd" type="button" data-add-tab><?php echo office_icon( 'plus', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Добавить вкладку</button>
			</fieldset>
			<fieldset class="sets__blocks" data-tab-order-of="<?php echo (int) $office_pid; ?>">
				<legend class="sets__h">Порядок вкладок<?php office_info_tip( 'tip-set-order', 'Переставляйте вкладки стрелками — порядок сразу сохраняется для этого проекта.' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></legend>
				<div class="sets__tlist" data-tab-order-list>
					<?php foreach ( $office_tabs as $office_tk => $office_tv ) : ?>
						<div class="sets__orow" data-order-row="<?php echo esc_attr( $office_tk ); ?>"<?php echo $office_tv[4] ? '' : ' data-order-hidden="1"'; ?>>
							<span class="sets__tlink"><?php echo office_icon( $office_tv[2], 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?><span data-order-label="<?php echo esc_attr( $office_tk ); ?>"><?php echo esc_html( $office_tv[0] ); ?></span></span>
							<div class="sets__oacts">
								<button class="sets__tbtn" type="button" data-tab-move="-1" aria-label="Выше" title="Выше"><?php echo office_icon( 'chev-up', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
								<button class="sets__tbtn" type="button" data-tab-move="1" aria-label="Ниже" title="Ниже"><?php echo office_icon( 'chev-down', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
							</div>
						</div>
					<?php endforeach; ?>
				</div>
			</fieldset>
			<?php office_block_switches( $office_project, array( 'checklist', 'materials', 'payments', 'fact', 'links' ), 'Клиенты эти блоки не видят. Данные блока не удаляются при отключении.' ); ?>
			<div class="sets__blocks sets__acts"><button class="menu__item menu__item--danger" type="button" data-project-archive><?php echo office_icon( 'archive' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Отправить в архив</button></div>
			<p class="sets__note sets__dates">Создан <b><?php echo esc_html( office_when( $office_project['created_at'] ?? null ) ); ?></b> · Изменён <b data-when-changed><?php echo esc_html( office_when( $office_project['activity_at'] ) ); ?></b></p>
		</div>
		<div class="dialog__foot"><button class="btn btn--ink" type="button" data-settings-close>Готово</button></div>
	</div>
</dialog>
