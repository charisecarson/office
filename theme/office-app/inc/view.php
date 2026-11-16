<?php
/**
 * Помощники вывода.
 *
 * @package Office\App
 */

defined( 'ABSPATH' ) || exit;

const OFFICE_APP_STATUSES = array(
	'none'        => 'Без статуса',
	'in_progress' => 'В работе',
	'paused'      => 'Пауза',
	'done'        => 'Готово',
);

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
		'<li data-id="%1$d" data-color="%2$s" data-flag="%3$s" data-title="%4$s"><div class="row row--lg row--project">%11$s<button class="st-btn" type="button" data-color-btn aria-haspopup="menu" aria-expanded="false" aria-label="%5$s" title="%6$s"><span class="st-dot" data-status="%2$s"></span></button>%7$s%8$s<button class="row__flag" type="button" data-flag-btn data-flag-slot aria-haspopup="menu" aria-label="%9$s" title="%10$s"><svg class="icon icon--sm flag" data-flag="%3$s" aria-hidden="true"><use href="#i-flag"/></svg></button><button class="grip grip--btn" type="button" data-project-grip aria-label="%12$s" title="Перетащи, чтобы изменить порядок. С клавиатуры: Alt + ↑ / ↓">%13$s</button></div>%14$s</li>',
		$id,
		esc_attr( $color ),
		esc_attr( $flag ),
		esc_attr( $title ),
		esc_attr( 'Цвет проекта «' . $title . '»: ' . $color_label . '. Изменить' ),
		esc_attr( 'Цвет: ' . $color_label ),
		$link, // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		$pill, // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		esc_attr( 'Метка проекта «' . $title . '»: ' . $flag_label . '. Изменить' ),
		esc_attr( $flag_label ),
		$toggle, // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		esc_attr( 'Порядок проекта «' . $title . '»: Alt + ↑ / ↓' ),
		office_icon( 'grip' ), // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		$tree // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
}

/**
 * Кнопка меню для телефона: открывает разделы и список проектов.
 */
function office_nav_toggle(): string {
	return '<button class="icon-btn nav-toggle" type="button" aria-label="Меню" aria-expanded="false" aria-controls="nav-panel" data-nav-toggle>'
		. office_icon( 'menu' ) . '</button>';
}

/**
 * Кнопка «Скопировать как Markdown» с выбором режима (ТЗ, 8.1). Скрипт берёт узел из data-export-node.
 *
 * @param int $id Узел: проект или задача.
 */
function office_export_menu( int $id ): void {
	?>
	<details class="menu menu--end" data-export-menu data-export-node="<?php echo (int) $id; ?>">
		<summary class="btn btn--soft btn--sm" aria-label="Скопировать как Markdown" title="Скопировать как Markdown"><?php echo office_icon( 'copy', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?><span class="btn__label">Скопировать как Markdown</span><?php echo office_icon( 'chev-down', 'icon--sm icon--chev' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></summary>
		<div class="menu__list">
			<button class="menu__item" type="button" data-export-mode="structure"><span class="menu__item-text">Структура<small>Дерево, статусы, метки, чек-листы</small></span></button>
			<button class="menu__item" type="button" data-export-mode="full"><span class="menu__item-text">Полностью<small>Плюс посты</small></span></button>
		</div>
	</details>
	<?php
}
