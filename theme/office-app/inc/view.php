<?php
/**
 * Помощники вывода.
 *
 * @package Office\App
 */

defined( 'ABSPATH' ) || exit;

const OFFICE_APP_STATUSES = array(
	'deadline'    => 'Дедлайн',
	'in_progress' => 'В работе',
	'queued'      => 'В очереди',
	'paused'      => 'Пауза',
	'none'        => 'Без статуса',
	'done'        => 'Готово',
);

// Цвета сегментов кольца по статусам, по часовой стрелке от верха; «Без статуса» в кольце не рисуется.
const OFFICE_APP_STATUS_COLORS = array(
	'deadline'    => 'var(--st-deadline)',
	'in_progress' => 'var(--st-progress)',
	'queued'      => 'var(--st-queue)',
	'paused'      => 'var(--st-pause)',
	'done'        => 'var(--st-done)',
);

/**
 * Сегменты кольца статусов из счётчиков.
 *
 * @param array<string,int> $counts Статус => число.
 * @return list<array{0:string,1:int}>
 */
function office_status_segments( array $counts ): array {
	$out = array();
	foreach ( OFFICE_APP_STATUS_COLORS as $key => $color ) {
		$out[] = array( $color, (int) ( $counts[ $key ] ?? 0 ) );
	}
	return $out;
}

/**
 * Подключает шаблон из templates/ с аргументами.
 *
 * @param string              $name Имя без расширения.
 * @param array<string,mixed> $args Аргументы ($args в шаблоне).
 */
function office_view( string $name, array $args = array() ): void {
	load_template( OFFICE_APP_DIR . '/templates/' . $name . '.php', false, $args );
}

/**
 * Иконка из спрайта.
 *
 * @param string $name  Имя без префикса i-.
 * @param string $classes Дополнительные классы.
 */
function office_icon( string $name, string $classes = '' ): string {
	return sprintf(
		'<svg class="icon%s" aria-hidden="true" focusable="false"><use href="#i-%s"/></svg>',
		$classes ? ' ' . esc_attr( $classes ) : '',
		esc_attr( $name )
	);
}

/**
 * Форма слова по числу: 1 проект, 2 проекта, 5 проектов.
 *
 * @param int    $n    Число.
 * @param string $one  Форма для 1.
 * @param string $few  Форма для 2–4.
 * @param string $many Форма для 5–20.
 */
function office_plural( int $n, string $one, string $few, string $many ): string {
	$n10  = $n % 10;
	$n100 = $n % 100;
	if ( 1 === $n10 && 11 !== $n100 ) {
		return $one;
	}
	if ( $n10 >= 2 && $n10 <= 4 && ( $n100 < 10 || $n100 >= 20 ) ) {
		return $few;
	}
	return $many;
}

/**
 * Число со словом.
 *
 * @param int    $n    Число.
 * @param string $one  Форма для 1.
 * @param string $few  Форма для 2–4.
 * @param string $many Форма для 5–20.
 */
function office_count( int $n, string $one, string $few, string $many ): string {
	return $n . ' ' . office_plural( $n, $one, $few, $many );
}

/**
 * Иконка часов: по клику показывает, когда создан и изменён проект или задача.
 *
 * @param string|null $created Создан (UTC).
 * @param string|null $changed Изменён (UTC).
 * @param bool        $fem     Женский род («создана»).
 */
function office_when_menu( ?string $created, ?string $changed, bool $fem = false ): void {
	$label = $fem ? 'Даты задачи' : 'Даты проекта';
	printf(
		'<details class="when" data-when-menu><summary class="icon-btn" aria-label="%1$s" title="%1$s">%2$s</summary><div class="when__pop">%3$s <b>%4$s</b><br>%5$s <b data-when-changed>%6$s</b></div></details>',
		esc_attr( $label ),
		office_icon( 'clock' ), // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		esc_html( $fem ? 'Создана' : 'Создан' ),
		esc_html( office_when( $created ) ),
		esc_html( $fem ? 'Изменена' : 'Изменён' ),
		esc_html( office_when( $changed ) )
	);
}

/**
 * Время изменения в часовом поясе сайта: «сегодня в 10:42», «вчера в 18:20», «28 октября», «3 марта 2025».
 *
 * @param string|null $iso Время в UTC (ISO 8601).
 */
function office_when( ?string $iso ): string {
	if ( ! $iso ) {
		return '';
	}
	try {
		$tz   = wp_timezone();
		$time = ( new DateTimeImmutable( $iso ) )->setTimezone( $tz );
		$now  = new DateTimeImmutable( 'now', $tz );
	} catch ( Exception $e ) {
		return '';
	}

	$months = array( 'января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря' );
	$day    = $time->format( 'Y-m-d' );

	if ( $day === $now->format( 'Y-m-d' ) ) {
		return 'сегодня в ' . $time->format( 'H:i' );
	}
	if ( $day === $now->modify( '-1 day' )->format( 'Y-m-d' ) ) {
		return 'вчера в ' . $time->format( 'H:i' );
	}
	$label = $time->format( 'j' ) . ' ' . $months[ (int) $time->format( 'n' ) - 1 ];
	return $time->format( 'Y' ) === $now->format( 'Y' ) ? $label : $label . ' ' . $time->format( 'Y' );
}

/**
 * Календарная дата в виде «сегодня», «завтра», «18 ноября», «3 марта 2027». Та же запись — в `calendar-text.js`.
 *
 * @param string|null $date Дата ГГГГ-ММ-ДД в часовом поясе сайта.
 */
function office_day_label( ?string $date ): string {
	if ( ! $date || ! preg_match( '/^(\d{4})-(\d{2})-(\d{2})$/', $date, $m ) ) {
		return '';
	}
	$today = wp_date( 'Y-m-d' );
	if ( $date === $today ) {
		return 'сегодня';
	}
	if ( $date === gmdate( 'Y-m-d', strtotime( $today . ' 00:00:00 UTC' ) + DAY_IN_SECONDS ) ) {
		return 'завтра';
	}
	$months = array( 'января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря' );
	$label  = (int) $m[3] . ' ' . $months[ (int) $m[2] - 1 ];
	return substr( $today, 0, 4 ) === $m[1] ? $label : $label . ' ' . $m[1];
}

/**
 * Длительность: «45 мин», «2 ч», «1 ч 30 мин». Та же запись — в `calendar-text.js`.
 *
 * @param int|null $minutes Минуты.
 */
function office_minutes_label( ?int $minutes ): string {
	if ( ! $minutes ) {
		return '';
	}
	$h = intdiv( $minutes, 60 );
	$m = $minutes % 60;
	return trim( ( $h ? $h . ' ч' : '' ) . ( $m ? ' ' . $m . ' мин' : '' ) );
}

/**
 * Группы с активными проектами текущего пользователя. Один запрос на страницу.
 *
 * @return list<array{group:array<string,mixed>,projects:list<array<string,mixed>>}>
 */
function office_grouped_projects(): array {
	static $cache = null;
	if ( null !== $cache ) {
		return $cache;
	}

	$by_group = array();
	foreach ( Office\Core\Projects::visible( get_current_user_id() ) as $project ) {
		$by_group[ (int) $project['group_id'] ][] = $project;
	}

	$cache = array();
	foreach ( Office\Core\Groups::all() as $group ) {
		if ( ! empty( $by_group[ $group['id'] ] ) ) {
			$cache[] = array(
				'group'    => $group,
				'projects' => $by_group[ $group['id'] ],
			);
		}
	}
	return $cache;
}

/**
 * Строка проекта на главной: стрелка раскрытия дерева задач, ссылка на проект и метка непрочитанного. У команды ещё кнопка
 * цвета слева, кнопка метки и ручка порядка справа (меню `data-status-menu`, скрипт `home.js`); клиенту цвет, метка и порядок
 * не показываются (DECISIONS № 381, 385). Дерево подгружается при раскрытии (`home-tree.js`).
 *
 * @param array<string,mixed> $project Проект из Projects::visible().
 * @param bool                $manage  Показывать кнопки цвета, метки и порядка.
 */
function office_project_row( array $project, bool $manage ): void {
	$id     = (int) $project['id'];
	$title  = (string) $project['title'];
	$link   = sprintf( '<a class="row__text" href="%s">%s</a>', esc_url( $project['url'] ), esc_html( $title ) );
	$pill   = office_new_pill( (int) $project['unread'] );
	$toggle = sprintf(
		'<button class="row__toggle" type="button" data-tree-toggle aria-expanded="false" aria-controls="ptree-%1$d" aria-label="%2$s" title="Задачи проекта">%3$s</button>',
		$id,
		esc_attr( 'Задачи проекта «' . $title . '»' ),
		office_icon( 'chev-right', 'icon--sm' )
	);
	$tree = sprintf( '<div class="ptree" id="ptree-%d" data-ptree hidden></div>', $id );
	if ( ! $manage ) {
		printf( '<li data-id="%d"><div class="row row--lg row--project">', $id ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		echo $toggle . $link . $pill . '</div>' . $tree . '</li>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		return;
	}
	$color       = in_array( $project['color'] ?? '', Office\Core\Projects::STATUSES, true ) ? $project['color'] : 'none';
	$flag        = isset( OFFICE_APP_FLAGS[ $project['flag'] ?? '' ] ) ? $project['flag'] : 'none';
	$color_label = OFFICE_APP_STATUSES[ $color ];
	$flag_label  = OFFICE_APP_FLAGS[ $flag ];
	printf(
		'<li data-id="%1$d" data-color="%2$s" data-flag="%3$s" data-title="%4$s"><div class="row row--lg row--project">%11$s<button class="st-btn" type="button" data-color-btn aria-haspopup="menu" aria-expanded="false" aria-label="%5$s" title="%6$s"><span class="st-dot" data-status="%2$s"></span></button>%7$s%8$s<button class="row__flag" type="button" data-flag-btn data-flag-slot aria-haspopup="menu" aria-label="%9$s" title="%10$s">%15$s</button><button class="grip grip--btn" type="button" data-project-grip aria-label="%12$s" title="Перетащи, чтобы изменить порядок. С клавиатуры: Alt + ↑ / ↓">%13$s</button></div>%14$s</li>',
		$id,
		esc_attr( $color ),
		esc_attr( $flag ),
		esc_attr( $title ),
		esc_attr( 'Цвет проекта «' . $title . '»: ' . $color_label . '. Изменить' ),
		esc_attr( $color_label ),
		$link, // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		$pill, // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		esc_attr( 'Метка проекта «' . $title . '»: ' . $flag_label . '. Изменить' ),
		esc_attr( $flag_label ),
		$toggle, // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		esc_attr( 'Порядок проекта «' . $title . '»: Alt + ↑ / ↓' ),
		office_icon( 'grip' ), // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		$tree, // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		office_flag_mark( $flag ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
}

/**
 * Кнопка меню для телефона: выдвигает рельсу с разделами.
 */
function office_nav_toggle(): string {
	return '<button class="icon-btn nav-toggle" type="button" aria-label="Меню" aria-expanded="false" aria-controls="rail" data-rail-open>'
		. office_icon( 'menu' ) . '</button>';
}

/**
 * Верхняя строка телефона: меню, название сайта, у экранов с правой колонкой — её кнопка.
 *
 * @param bool $side Показать кнопку правой колонки.
 */
function office_mbar( bool $side = false, string $settings = '' ): void {
	?>
	<div class="mbar">
		<?php echo office_nav_toggle(); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
		<span><?php echo esc_html( get_bloginfo( 'name' ) ); ?></span>
		<?php if ( '' !== $settings ) : ?>
			<button class="icon-btn mbar__set" type="button" aria-haspopup="dialog" aria-controls="item-settings" aria-label="<?php echo esc_attr( $settings ); ?>" title="<?php echo esc_attr( $settings ); ?>" data-settings-open><?php echo office_icon( 'settings' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
		<?php endif; ?>
		<?php
		if ( $side ) {
			office_side_toggle();
		}
		?>
	</div>
	<?php
}

/**
 * Стрелка быстрого перехода в крошках: меню ссылок по группам (шаг 14; прежнее меню вкладок проекта, № 731). Текущее отмечено.
 *
 * @param list<array{title:string,items:list<array<string,mixed>>}> $groups  Группы; пустое название — без подписи.
 * @param list<int>                                                 $current Отмеченные узлы.
 * @param string                                                    $label   Подпись для чтения с экрана.
 * @param string                                                    $title   Подсказка.
 */
function office_crumb_menu( array $groups, array $current, string $label, string $title ): void {
	$labelled = count( array_filter( $groups, static fn( $g ) => '' !== $g['title'] ) ) > 0;
	?>
	<details class="menu crumbs__menu" data-crumb-menu>
		<summary class="qb" aria-label="<?php echo esc_attr( $label ); ?>" title="<?php echo esc_attr( $title ); ?>"><?php echo office_icon( 'chev-down', 'icon--sm icon--chev' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></summary>
		<div class="menu__list crumbs__list">
			<?php foreach ( $groups as $group ) : ?>
				<?php if ( $labelled && '' !== $group['title'] ) : ?>
					<p class="crumbs__group"><?php echo esc_html( $group['title'] ); ?></p>
				<?php endif; ?>
				<?php foreach ( $group['items'] as $item ) : ?>
					<a class="menu__item" href="<?php echo esc_url( $item['url'] ); ?>"<?php echo in_array( (int) $item['id'], $current, true ) ? ' aria-current="true"' : ''; ?>><span class="st-dot" data-status="<?php echo esc_attr( $item['dot'] ?? 'none' ); ?>"></span><span class="crumbs__title"><?php echo esc_html( $item['title'] ); ?></span><?php echo office_icon( 'check', 'icon--current' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></a>
				<?php endforeach; ?>
			<?php endforeach; ?>
		</div>
	</details>
	<?php
}

/**
 * Кнопка «Свернуть колонку» / «Развернуть колонку»; одна и та же на всех экранах проекта и задачи.
 */
function office_side_toggle(): void {
	$open  = office_app_side_open();
	$label = $open ? 'Свернуть колонку' : 'Развернуть колонку';
	printf(
		'<button class="tgl" type="button" aria-pressed="%1$s" aria-expanded="%1$s" aria-controls="rcol" aria-label="%2$s" title="%2$s" data-side-toggle>%3$s<span>%2$s</span></button>',
		$open ? 'true' : 'false',
		esc_attr( $label ),
		office_icon( 'panel-right' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
}

/**
 * Кнопки справа в строке пути (вместо прежней плашки настроек, DECISIONS № 578): «Настройки» открывает окно настроек
 * проекта или задачи (`#item-settings`), рядом «Свернуть колонку». Без подписи окна — только кнопка колонки.
 *
 * @param string $settings Подпись окна для скринридера: «Настройки проекта», «Настройки задачи»; пусто — окна нет.
 * @param bool   $side     Показывать кнопку колонки.
 */
function office_path_actions( string $settings = '', bool $side = true ): void {
	echo '<div class="pathbar__a">';
	if ( '' !== $settings ) {
		printf(
			'<button class="pbtn" type="button" aria-haspopup="dialog" aria-controls="item-settings" aria-label="%1$s" title="%1$s" data-settings-open>%2$s<span>Настройки</span></button>',
			esc_attr( $settings ),
			office_icon( 'settings' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		);
	}
	if ( $side ) {
		office_side_toggle();
	}
	echo '</div>';
}

/**
 * Блоки правой колонки, которые владелица включает в настройках проекта (ТЗ, 3.1; DECISIONS № 579): ключ → подпись и где стоит.
 *
 * @return array<string,array{0:string,1:string}>
 */
function office_side_blocks(): array {
	return array(
		'checklist' => array( 'Чек-лист проекта', 'Задачи, канбан и информация' ),
		'materials' => array( 'Сбор материалов', 'Задачи, канбан и информация' ),
		'payments'  => array( 'Оплаты по этапам', 'Задачи, канбан и информация' ),
		'fact'      => array( 'План и факт', 'Экран задачи' ),
		'links'     => array( 'Карта зависимостей', 'Экран задачи' ),
	);
}

/**
 * Включён ли блок правой колонки у проекта.
 *
 * @param array<string,mixed> $project Проект из Projects::get().
 * @param string              $key     materials, payments, fact или links.
 */
function office_block_on( array $project, string $key ): bool {
	return ! empty( $project['blocks'][ $key ] );
}

/**
 * Значок «i» с пояснением: текст по наведению, по фокусу клавиатуры и по нажатию (src/js/info-tip.js).
 *
 * @param string $id   Уникальный id подсказки.
 * @param string $text Текст пояснения.
 */
function office_info_tip( string $id, string $text ): void {
	printf(
		'<span class="itip"><button class="itip__b" type="button" aria-label="Пояснение" aria-describedby="%1$s" aria-expanded="false">i</button><span class="itip__t" id="%1$s" role="tooltip">%2$s</span></span>',
		esc_attr( $id ),
		esc_html( $text )
	);
}

/**
 * Флажки блоков правой колонки в окне настроек. Сохраняет `project-settings.js` сразу при нажатии.
 *
 * @param array<string,mixed> $project Проект.
 * @param list<string>        $keys    Какие блоки показать.
 * @param string              $note    Пояснение под заголовком.
 */
function office_block_switches( array $project, array $keys, string $note ): void {
	$all = office_side_blocks();
	?>
	<fieldset class="sets__blocks" data-blocks-of="<?php echo (int) $project['id']; ?>">
		<legend class="sets__h">Блоки в правой колонке<?php office_info_tip( 'tip-set-blocks', $note ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></legend>
		<?php foreach ( $keys as $key ) : ?>
			<label class="sets__ck"><input class="check" type="checkbox" data-set-block="<?php echo esc_attr( $key ); ?>"<?php checked( office_block_on( $project, $key ) ); ?>><span><?php echo esc_html( $all[ $key ][0] ); ?><?php office_info_tip( 'tip-set-block-' . $key, $all[ $key ][1] ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></span></label>
		<?php endforeach; ?>
	</fieldset>
	<?php
}

/**
 * Начало правой колонки (sticky, белая): кнопка закрытия на телефоне и внутренний контейнер блоков. Закрывает office_rcol_end().
 *
 * @param string $label    Подпись колонки для скринридера.
 * @param string $attrs    Дополнительные атрибуты (уже экранированные).
 * @param bool   $remember Учитывать общий выбор «Свернуть колонку»; у экранов без этой кнопки колонка открыта всегда.
 */
function office_rcol_start( string $label, string $attrs = '', bool $remember = true ): void {
	printf(
		'<aside class="rcol" id="rcol" aria-label="%s"%s%s>',
		esc_attr( $label ),
		! $remember || office_app_side_open() ? '' : ' hidden',
		$attrs // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	printf(
		'<div class="rcol__xw"><button class="icon-btn rcol__x" type="button" aria-label="Закрыть колонку" title="Закрыть колонку" data-side-close>%s</button></div><div class="rcol__in">',
		office_icon( 'x' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
}

/**
 * Конец правой колонки.
 *
 * @param bool $wide Показать в футере кнопку ширины («Развернуть шире» / «Сделать уже»); только для команды на экранах проекта и задачи.
 *                   Работу кнопки ведёт src/js/side-wide.js, на телефоне её нет.
 */
function office_rcol_end( bool $wide = false ): void {
	echo '</div>';
	if ( $wide ) {
		printf(
			'<div class="rcol__foot"><button class="rcol__wide" type="button" data-side-wide aria-pressed="false">%1$s%2$s<span>Развернуть шире</span></button></div>',
			office_icon( 'wide', 'icon--sm rcol__wide-on' ), // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
			office_icon( 'narrow', 'icon--sm rcol__wide-off' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		);
	}
	echo '</aside>';
}

/**
 * Кнопка «Импорт и экспорт» в строке .navg__f страницы проекта, страницы-инструмента и задачи: меню строит src/js/io-menu.js
 * (один источник подписей и значков для всех страниц), скрипт страницы подставляет свой набор пунктов.
 *
 * @param string $kind project (задачи, канбан, информация), tool (страница-инструмент) или task (задача).
 * @param int    $node Узел: проект для kind = project, задача для kind = task.
 */
function office_io_button( string $kind, int $node = 0 ): void {
	printf(
		'<button class="sbtn iobtn" type="button" aria-haspopup="menu" aria-expanded="false" data-io="%1$s" data-io-node="%2$d">%3$s<span>Импорт и экспорт</span>%4$s</button>',
		esc_attr( $kind ),
		(int) $node,
		office_icon( 'import', 'icon--sm' ), // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		office_icon( 'chev-down', 'icon--sm icon--chev' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
}
