<?php
/**
 * Настройки: группы проектов, теги карточек, календарь (лимиты, резерв, категории), клиенты, письма, файлы, сведения о сервере.
 *
 * @package Office\App
 */

defined( 'ABSPATH' ) || exit;

$office_groups   = Office\Core\Groups::all();
$office_settings = Office\Core\Settings::to_array();
$office_ip       = Office\Core\Login_Limiter::client_ip();
$office_proxy    = defined( 'OFFICE_TRUSTED_PROXY_HEADER' ) ? (string) OFFICE_TRUSTED_PROXY_HEADER : '';

$office_calendar   = $office_settings['calendar'];
$office_categories = Office\Core\Categories::all();
$office_types      = Office\Core\Project_Types::all();
$office_weekdays   = array( 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс' );
$office_day_names  = array( 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота', 'воскресенье' );
$office_today_parts   = array(
	'now'    => 'Сейчас и далее',
	'plan'   => 'План на день',
	'missed' => 'Просроченное и несделанное',
);
$office_today_screens = array(
	'projects' => 'Все проекты',
	'project'  => 'Проект',
	'task'     => 'Задача',
	'board'    => 'Канбан, информация и страницы-инструменты проекта',
);
$office_sections   = array(
	'set-groups' => 'Проекты',
	'set-cal'    => 'Календарь',
	'set-clients' => 'Клиенты',
	'set-mail'   => 'Письма',
	'set-files'  => 'Файлы',
	'set-server' => 'Сервер',
);
$office_hours      = static fn( int $minutes ): string => (string) round( $minutes / 60, 2 );

/**
 * Где занята категория: «2 проекта · 1 дело» или «не используется».
 */
$office_category_use = static function ( array $c ): string {
	$parts = array();
	if ( $c['projects'] ) {
		$parts[] = office_count( $c['projects'], 'проект', 'проекта', 'проектов' );
	}
	if ( $c['items'] ) {
		$parts[] = office_count( $c['items'], 'дело', 'дела', 'дел' );
	}
	return $parts ? implode( ' · ', $parts ) : 'не используется';
};

$office_category_row = static function ( array $c ) use ( $office_category_use ): void {
	?>
	<li class="row" data-id="<?php echo (int) $c['id']; ?>" data-used="<?php echo (int) ( $c['projects'] + $c['items'] ); ?>">
		<span class="grip" data-grip title="Перетащи, чтобы изменить порядок. С клавиатуры: Alt + ↑ / ↓"><?php echo office_icon( 'grip' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></span>
		<input class="row__input" type="text" value="<?php echo esc_attr( $c['name'] ); ?>" data-saved="<?php echo esc_attr( $c['name'] ); ?>" maxlength="100" aria-label="Название категории" data-category-name>
		<span class="row__meta" data-category-count><?php echo esc_html( $office_category_use( $c ) ); ?></span>
		<button class="icon-btn icon-btn--sm row__ghost" type="button" data-category-delete
			aria-label="<?php echo esc_attr( 'Удалить категорию «' . $c['name'] . '»' ); ?>"
			title="Удалить категорию"><?php echo office_icon( 'trash' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
	</li>
	<?php
};

$office_type_row = static function ( array $t ): void {
	?>
	<li class="row" data-id="<?php echo (int) $t['id']; ?>" data-used="<?php echo (int) $t['projects']; ?>">
		<span class="grip" data-grip title="Перетащи, чтобы изменить порядок. С клавиатуры: Alt + ↑ / ↓"><?php echo office_icon( 'grip' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></span>
		<input class="row__input" type="text" value="<?php echo esc_attr( $t['name'] ); ?>" data-saved="<?php echo esc_attr( $t['name'] ); ?>" maxlength="100" aria-label="Название типа" data-project-type-name>
		<span class="row__meta" data-project-type-count><?php echo esc_html( $t['projects'] ? office_count( $t['projects'], 'проект', 'проекта', 'проектов' ) : 'не используется' ); ?></span>
		<button class="icon-btn icon-btn--sm row__ghost" type="button" data-project-type-delete
			aria-label="<?php echo esc_attr( 'Удалить тип «' . $t['name'] . '»' ); ?>"
			title="Удалить тип"><?php echo office_icon( 'trash' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
	</li>
	<?php
};

$office_group_row = static function ( array $g ): void {
	$office_busy = $g['total'] > 0;
	?>
	<li class="row" data-id="<?php echo (int) $g['id']; ?>">
		<span class="grip" data-grip title="Перетащи, чтобы изменить порядок. С клавиатуры: Alt + ↑ / ↓"><?php echo office_icon( 'grip' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></span>
		<input class="row__input" type="text" value="<?php echo esc_attr( $g['name'] ); ?>" data-saved="<?php echo esc_attr( $g['name'] ); ?>" maxlength="100" aria-label="Название группы" data-group-name>
		<span class="row__meta" data-group-count><?php echo esc_html( $g['total'] ? office_count( $g['total'], 'проект', 'проекта', 'проектов' ) : 'нет проектов' ); ?></span>
		<button class="icon-btn icon-btn--sm row__ghost" type="button" data-group-delete
			<?php disabled( $office_busy ); ?>
			aria-label="<?php echo esc_attr( 'Удалить группу «' . $g['name'] . '»' ); ?>"
			title="<?php echo esc_attr( $office_busy ? 'В группе есть проекты, удалить нельзя' : 'Удалить группу' ); ?>"><?php echo office_icon( 'trash' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
	</li>
	<?php
};
?>
<main class="main" id="main" data-settings>
	<?php office_mbar(); ?>

	<div class="pathbar">
		<nav aria-label="Путь">
			<ol class="crumbs">
				<li><a href="<?php echo esc_url( home_url( '/' ) ); ?>">Главная</a></li>
			</ol>
		</nav>
	</div>

	<header class="ttl">
		<h1 class="page-title">Настройки</h1>
		<div class="ttl__a"><a class="btn btn--line" href="<?php echo esc_url( wp_logout_url( home_url( '/' ) ) ); ?>">Выйти</a></div>
	</header>

	<nav class="navg" aria-label="Разделы настроек" data-set-nav>
		<div class="navg__top">
			<div class="navg__t">
				<?php foreach ( $office_sections as $office_id => $office_name ) : ?>
					<a class="navg__a" href="#<?php echo esc_attr( $office_id ); ?>" data-set-tab="<?php echo esc_attr( $office_id ); ?>"><?php echo esc_html( $office_name ); ?></a>
				<?php endforeach; ?>
			</div>
		</div>
		<div class="navg__f"><span class="navg__note">Переключатели и списки сохраняются сразу, формы — кнопкой «Сохранить».</span></div>
	</nav>

	<div class="page set">

		<section class="group" id="set-groups" aria-labelledby="set-groups-title">
			<div class="block__head">
				<h2 class="section-title" id="set-groups-title">Группы проектов <span class="count" data-groups-count><?php echo count( $office_groups ); ?></span></h2>
			</div>
			<div class="panel">
				<ul data-groups>
					<?php array_map( $office_group_row, $office_groups ); ?>
				</ul>
				<template data-group-template>
					<?php
					$office_group_row(
						array(
							'id'    => 0,
							'name'  => '',
							'total' => 0,
						)
					);
					?>
				</template>
				<form class="add-row" data-group-add>
					<?php echo office_icon( 'plus', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
					<input type="text" name="name" maxlength="100" autocomplete="off" placeholder="Новая группа" aria-label="Новая группа">
					<span class="add-row__hint">Enter — добавить</span>
				</form>
			</div>
		</section>

		<section class="group" aria-labelledby="set-types-title">
			<div class="block__head">
				<h2 class="section-title" id="set-types-title">Типы проектов <span class="count" data-project-types-count><?php echo count( $office_types ); ?></span></h2>
			</div>
			<div class="panel">
				<ul data-project-types aria-labelledby="set-types-title">
					<?php array_map( $office_type_row, $office_types ); ?>
				</ul>
				<template data-project-type-template>
					<?php
					$office_type_row(
						array(
							'id'       => 0,
							'name'     => '',
							'projects' => 0,
						)
					);
					?>
				</template>
				<form class="add-row" data-project-type-add>
					<?php echo office_icon( 'plus', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
					<input type="text" name="name" maxlength="100" autocomplete="off" placeholder="Новый тип" aria-label="Новый тип">
					<span class="add-row__hint">Enter — добавить</span>
				</form>
			</div>
			<p class="field__hint tags-hint">Тип — необязательная метка проекта («Сайт» и т. п.), показана в шапке проекта; выбирается там же. Статуса у проекта нет, группы с типами не связаны. После удаления типа его проекты остаются без типа.</p>
		</section>

		<section class="group" aria-labelledby="set-tags-title">
			<div class="block__head">
				<h2 class="section-title" id="set-tags-title">Теги карточек</h2>
			</div>
			<div class="panel" data-tags></div>
			<p class="field__hint tags-hint">Одни теги на «Информацию» проектов и «Справочник». Встроенные можно переименовать и сменить значок, удалить нельзя. Карточки удалённого тега становятся «Данными». В Markdown тег пишется в квадратных скобках: <code>[доступы]</code>.</p>
		</section>

		<section class="group" id="set-cal" aria-labelledby="set-cal-title">
			<div class="block__head">
				<h2 class="section-title" id="set-cal-title">Календарь</h2>
			</div>
			<form class="panel settings-form" data-calendar-form novalidate>
				<fieldset class="field">
					<legend class="field__label">Лимит часов на день</legend>
					<div class="week-fields">
						<?php foreach ( $office_weekdays as $office_i => $office_wd ) : ?>
							<label class="field"><span class="field__label"><?php echo esc_html( $office_wd ); ?></span><input class="input input--num" type="number" name="limit_<?php echo (int) $office_i; ?>" min="0" max="24" step="0.5" inputmode="decimal" required value="<?php echo esc_attr( $office_hours( $office_calendar['limits_min'][ $office_i ] ) ); ?>" aria-label="<?php echo esc_attr( 'Лимит часов: ' . $office_day_names[ $office_i ] ); ?>"></label>
						<?php endforeach; ?>
					</div>
				</fieldset>
				<p class="field__hint">Сколько часов работы помещается в день. 0 — выходной: шкалы загрузки в этот день нет.</p>
				<label class="field">
					<span class="field__label">Резерв, часов в день</span>
					<input class="input input--num" type="number" name="reserve" min="0" max="24" step="0.5" inputmode="decimal" required value="<?php echo esc_attr( $office_hours( $office_calendar['reserve_min'] ) ); ?>">
				</label>
				<p class="field__hint">Запас на непредвиденное в дни с лимитом больше 0. День считается перегруженным, когда запланировано больше, чем лимит минус резерв. Резерв не может быть больше лимита рабочего дня.</p>
				<p class="form-msg" role="alert" hidden data-form-msg></p>
				<button class="btn btn--primary" type="submit">Сохранить</button>
			</form>

			<div class="block__head block__head--sub">
				<h3 class="section-title" id="set-today-title">Блок «Сегодня» и напоминания</h3>
			</div>
			<div class="panel settings-form" data-today-settings aria-labelledby="set-today-title">
				<fieldset class="field">
					<legend class="field__label">Что показывает «Сегодня»</legend>
					<div class="switch-list">
						<?php foreach ( $office_today_parts as $office_key => $office_label ) : ?>
							<label class="switch"><input type="checkbox" data-today-flag="today_parts" value="<?php echo esc_attr( $office_key ); ?>"<?php checked( $office_calendar['today_parts'][ $office_key ] ); ?>><?php echo esc_html( $office_label ); ?></label>
						<?php endforeach; ?>
					</div>
				</fieldset>
				<fieldset class="field">
					<legend class="field__label">На каких экранах он виден</legend>
					<div class="switch-list">
						<?php foreach ( $office_today_screens as $office_key => $office_label ) : ?>
							<label class="switch"><input type="checkbox" data-today-flag="today_screens" value="<?php echo esc_attr( $office_key ); ?>"<?php checked( $office_calendar['today_screens'][ $office_key ] ); ?>><?php echo esc_html( $office_label ); ?></label>
						<?php endforeach; ?>
					</div>
				</fieldset>
				<p class="field__hint">Блок стоит первым в правой колонке. В заголовке — дата и загрузка дня; по умолчанию он виден на всех экранах команды, включая канбан, информацию и страницы-инструменты проекта.</p>
				<fieldset class="field">
					<legend class="field__label">Напоминания</legend>
					<div class="switch-list">
						<label class="switch"><input type="checkbox" data-today-flag="reminders"<?php checked( $office_calendar['reminders'] ); ?>>Напоминать о начале блока</label>
					</div>
				</fieldset>
				<p class="field__hint">Когда наступает время начала блока, открытая страница показывает сообщение внизу экрана и заголовок вкладки мигает. Без звука и системных уведомлений; одно напоминание на блок на каждом устройстве. Закрытая вкладка не напоминает.</p>
			</div>

			<div class="block__head block__head--sub">
				<h3 class="section-title" id="set-cat-title">Категории <span class="count" data-categories-count><?php echo count( $office_categories ); ?></span></h3>
			</div>
			<div class="panel">
				<ul data-categories aria-labelledby="set-cat-title">
					<?php array_map( $office_category_row, $office_categories ); ?>
				</ul>
				<template data-category-template>
					<?php
					$office_category_row(
						array(
							'id'       => 0,
							'name'     => '',
							'projects' => 0,
							'items'    => 0,
						)
					);
					?>
				</template>
				<form class="add-row" data-category-add>
					<?php echo office_icon( 'plus', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
					<input type="text" name="name" maxlength="100" autocomplete="off" placeholder="Новая категория" aria-label="Новая категория">
					<span class="add-row__hint">Enter — добавить</span>
				</form>
			</div>
			<p class="field__hint tags-hint">Категории — свой список, с группами проектов он не связан. У проекта одна категория (меню проекта, «Категория…»), её получают все его задачи; у дела без проекта категория своя. Новый проект получает первую категорию списка. После удаления категории её проекты и дела остаются без категории.</p>
		</section>

		<?php office_view( 'parts/settings-clients' ); ?>

		<section class="group" id="set-mail" aria-labelledby="set-mail-title">
			<div class="block__head">
				<h2 class="section-title" id="set-mail-title">Письма о комментариях</h2>
			</div>
			<div class="panel">
				<div class="row row--lg">
					<span class="row__text">Присылать мне письма о комментариях клиентов<span class="client__sub"><?php echo esc_html( implode( ', ', array_map( static fn( $u ) => $u->user_email, get_users( array( 'capability' => 'office_manage' ) ) ) ) ); ?> · не чаще раза в 30 минут по задаче</span></span>
					<label class="switch"><input type="checkbox" data-comment-mail<?php checked( $office_settings['comment_mail'] ); ?> aria-label="Присылать письма о комментариях клиентов"><span class="sr">Присылать</span></label>
				</div>
			</div>
		</section>

		<section class="group" id="set-files" aria-labelledby="set-files-title">
			<div class="block__head">
				<h2 class="section-title" id="set-files-title">Файлы</h2>
			</div>
			<div class="panel srows">
				<form class="srow" data-settings-form novalidate>
					<div class="srow__t">
						<label class="srow__l" for="set-max-file">Лимит размера файла</label>
						<p class="srow__d">Хостинг принимает файлы до <?php echo (int) $office_settings['host_limit_mb']; ?> МБ.</p>
					</div>
					<div class="srow__c">
						<input class="input input--num" id="set-max-file" type="number" name="max_file_mb" min="1" max="<?php echo (int) $office_settings['host_limit_mb']; ?>" step="1" required value="<?php echo (int) $office_settings['max_file_mb']; ?>">
						<span class="srow__u">МБ</span>
						<button class="btn btn--primary" type="submit">Сохранить</button>
					</div>
					<p class="form-msg srow__m" role="alert" hidden data-form-msg></p>
				</form>
				<div class="srow" data-files-check>
					<div class="srow__t">
						<p class="srow__l">Защита каталога файлов</p>
						<p class="srow__d">Файлы лежат в <code>uploads/office-private</code>, прямой доступ к ним закрыт файлом <code>.htaccess</code>. На некоторых хостингах правила из него не действуют: проверка пробует открыть пробный файл по прямой ссылке.</p>
					</div>
					<div class="srow__c">
						<button class="btn btn--soft" type="button" data-files-check-run>Проверить каталог</button>
					</div>
					<p class="form-msg srow__m" role="status" hidden data-files-check-msg></p>
				</div>
			</div>
		</section>

		<section class="group" id="set-server" aria-labelledby="set-server-title">
			<div class="block__head">
				<h2 class="section-title" id="set-server-title">Сервер</h2>
			</div>
			<dl class="panel facts">
				<dt>Соединение</dt>
				<dd><?php echo is_ssl() ? 'HTTPS' : '<strong class="warn">не HTTPS</strong> — включи перенаправление на HTTPS в панели хостинга или проверь настройку прокси (docs/INSTALL.md)'; ?></dd>
				<dt>Твой IP глазами сервера</dt>
				<dd>
					<?php echo esc_html( $office_ip ); ?>
					<span class="facts__note"><?php echo esc_html( $office_proxy ? 'из заголовка ' . $office_proxy : 'из REMOTE_ADDR' ); ?></span>
				</dd>
				<dt>Схема базы</dt>
				<dd>версия <?php echo (int) Office\Core\Schema::installed_version(); ?></dd>
				<dt>Поиск</dt>
				<dd>
					<?php $office_ft = Office\Core\Schema::fulltext_status(); ?>
					<?php if ( $office_ft['ready'] ) : ?>
						полнотекстовый индекс создан<span class="facts__note"><?php echo esc_html( 'слова короче ' . max( 3, $office_ft['min_token'] ) . ' знаков ищутся без индекса' ); ?></span>
					<?php else : ?>
						<strong class="warn">индекса нет</strong> — поиск работает без него и медленнее. Деактивируй и снова активируй плагин «Office Core», индекс создастся заново (docs/INSTALL.md)
					<?php endif; ?>
				</dd>
				<dt>Версии</dt>
				<dd>WordPress <?php echo esc_html( get_bloginfo( 'version' ) ); ?>, PHP <?php echo esc_html( PHP_VERSION ); ?>, плагин <?php echo esc_html( OFFICE_CORE_VERSION ); ?>, тема <?php echo esc_html( OFFICE_APP_VERSION ); ?></dd>
			</dl>
		</section>

	</div>
</main>
