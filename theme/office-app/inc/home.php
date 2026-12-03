<?php
/**
 * «Главная» и «Все проекты» (шаг 10.2): приветствие, данные проектов, карточки, кольца.
 *
 * @package Office\App
 */

defined( 'ABSPATH' ) || exit;

/**
 * Фразы приветствия по времени суток. `{n}` — имя; без имени оборот «, {n}» убирается.
 *
 * @return array<string,list<string>>
 */
function office_greeting_phrases(): array {
	return array(
		'morning' => array(
			'Бодрое утро, {n}! Сегодня точно всё получится',
			'Новый день, новые свершения!',
			'С добрым утром, {n}! Начнём с лёгкого',
			'Утро доброе, самое время для дел. И чашечки кофе?',
			'Доброе утро, {n}! Список дел уже в предвкушении',
			'Утро! У этого дня большой потенциал',
		),
		'day'     => array(
			'Добрый день, {n}! Всё идёт как надо',
			'Хороший день, чтобы закрыть пару дел',
			'Добрый день, {n}! Самое продуктивное время',
			'Полдня позади, полдня впереди!',
			'Добрый день, {n}! Кофе-брейк уже заслужен?',
			'Середина дня: галочки набирают ход',
		),
		'evening' => array(
			'Добрый вечер, {n}',
			'Вечер: можно подвести итоги',
			'Добрый вечер, {n}. Чай уже заварен?',
			'Вечер на дворе, но дела не ждут?',
			'Добрый вечер, {n}! День почти в кармане',
			'Вечер. Самое время похвалить себя за сделанное',
		),
		'night'   => array(
			'Не спится, ночная сова?',
			'Ночь на дворе: может, всё-таки спать?',
			'Тсс, город спит. Дела тоже',
			'Поздно уже. Может, пора спать?',
			'Луна на дежурстве, тебе можно сдать смену',
			'Даже совам иногда нужен сон',
		),
	);
}

/**
 * Часть суток: утро 6–12, день 12–18, вечер 18–23, ночь 23–6.
 *
 * @param int $hour Час 0–23 в часовом поясе сайта.
 */
function office_greeting_part( int $hour ): string {
	if ( $hour < 6 || $hour >= 23 ) {
		return 'night';
	}
	if ( $hour < 12 ) {
		return 'morning';
	}
	return $hour < 18 ? 'day' : 'evening';
}

/**
 * Приветствие: случайная фраза своей части суток, с псевдонимом («Отображаемое имя») там, где есть прямое обращение; при пустом — имя.
 *
 * @param int|null $hour Час; по умолчанию текущий на сайте.
 * @param int|null $pick Номер фразы; по умолчанию случайный.
 */
function office_greeting( ?int $hour = null, ?int $pick = null ): string {
	$list = office_greeting_phrases()[ office_greeting_part( $hour ?? (int) wp_date( 'G' ) ) ];
	$text = $list[ ( $pick ?? wp_rand( 0, count( $list ) - 1 ) ) % count( $list ) ];
	$user = wp_get_current_user();
	$name = trim( (string) $user->display_name );
	if ( '' === $name ) {
		$name = trim( (string) $user->first_name );
	}
	return '' === $name ? str_replace( array( ', {n}', ' {n}' ), '', $text ) : str_replace( '{n}', $name, $text );
}

/**
 * Дата для срока проекта: «5 дек.», в другом году — «5 дек. 2027».
 *
 * @param string $date ГГГГ-ММ-ДД.
 */
function office_short_date( string $date ): string {
	if ( ! preg_match( '/^(\d{4})-(\d{2})-(\d{2})$/', $date, $m ) ) {
		return '';
	}
	$months = array( 'янв.', 'февр.', 'мар.', 'апр.', 'мая', 'июн.', 'июл.', 'авг.', 'сент.', 'окт.', 'нояб.', 'дек.' );
	$label  = (int) $m[3] . ' ' . $months[ (int) $m[2] - 1 ];
	return wp_date( 'Y' ) === $m[1] ? $label : $label . ' ' . $m[1];
}

/**
 * Проекты по группам с готовностью, просрочкой и сроком: один расчёт на страницу.
 *
 * @return list<array{group:array<string,mixed>,projects:list<array<string,mixed>>}>
 */
function office_projects_overview(): array {
	static $cache = null;
	if ( null !== $cache ) {
		return $cache;
	}
	$entries = office_grouped_projects();
	$ids     = array();
	foreach ( $entries as $entry ) {
		$ids = array_merge( $ids, array_column( $entry['projects'], 'id' ) );
	}
	$late  = Office\Core\Projects::late_counts( $ids );
	$today = Office\Core\Calendar::num( Office\Core\Calendar::today() );
	$order = 0;

	$cache = array();
	foreach ( $entries as $entry ) {
		$list = array();
		foreach ( $entry['projects'] as $p ) {
			$total      = (int) $p['tasks'];
			$done       = (int) ( $p['counts']['done'] ?? 0 );
			$due        = ! empty( $p['due_on'] ) ? (string) $p['due_on'] : '';
			$p['done']  = $done;
			$p['pct']   = $total ? (int) round( 100 * $done / $total ) : 0;
			$p['late']  = (int) ( $late[ (int) $p['id'] ] ?? 0 );
			$p['due']   = $due;
			$p['left']  = '' !== $due ? Office\Core\Calendar::num( $due ) - $today : null;
			$p['order'] = $order++;
			$p['color'] = in_array( $p['color'] ?? '', Office\Core\Projects::STATUSES, true ) ? $p['color'] : 'none';
			$p['flag']  = isset( OFFICE_APP_FLAGS[ $p['flag'] ?? '' ] ) ? $p['flag'] : 'none';
			$list[]     = $p;
		}
		$cache[] = array(
			'group'    => $entry['group'],
			'projects' => $list,
		);
	}
	return $cache;
}

/**
 * Плоский список проектов обзора.
 *
 * @return list<array<string,mixed>>
 */
function office_projects_flat(): array {
	$out = array();
	foreach ( office_projects_overview() as $entry ) {
		foreach ( $entry['projects'] as $p ) {
			$out[] = $p;
		}
	}
	return $out;
}

/**
 * Пилюля «N новых» для карточки проекта: значок сообщения, фон `--lane`.
 *
 * @param int $n Сколько непрочитанных.
 */
function office_newc( int $n ): string {
	if ( $n <= 0 ) {
		return '';
	}
	$word = 1 === $n % 10 && 11 !== $n % 100 ? 'новый' : 'новых';
	return sprintf(
		'<span class="newc" title="%s">%s%d %s</span>',
		esc_attr( 'Непрочитанных комментариев: ' . $n ),
		office_icon( 'message' ), // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		$n,
		esc_html( $word )
	);
}

/**
 * Кнопка цвета (статуса) проекта: открывает общее меню статуса, скрипт `projects.js` и `home.js`.
 *
 * @param array<string,mixed> $p Проект из office_projects_overview().
 */
function office_project_color_btn( array $p ): string {
	$label = OFFICE_APP_STATUSES[ $p['color'] ];
	return sprintf(
		'<button class="st-btn" type="button" data-color-btn aria-haspopup="menu" aria-expanded="false" aria-label="%s" title="%s"><span class="st-dot" data-status="%s"></span></button>',
		esc_attr( 'Цвет проекта «' . $p['title'] . '»: ' . $label . '. Изменить' ),
		esc_attr( $label ),
		esc_attr( $p['color'] )
	);
}

/**
 * Кнопка метки проекта (текст «Важное» / «Важное и срочное»; у проекта без метки видна при наведении).
 *
 * @param array<string,mixed> $p Проект.
 */
function office_project_flag_btn( array $p ): string {
	$label = OFFICE_APP_FLAGS[ $p['flag'] ];
	return sprintf(
		'<button class="row__flag" type="button" data-flag-btn data-flag-slot aria-haspopup="menu" aria-expanded="false" aria-label="%s" title="%s">%s</button>',
		esc_attr( 'Метка проекта «' . $p['title'] . '»: ' . $label . '. Изменить' ),
		esc_attr( $label ),
		office_flag_mark( $p['flag'] ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
}

/**
 * Срок и просрочка проекта в виде пилюль.
 *
 * @param array<string,mixed> $p Проект.
 */
function office_project_dues( array $p ): string {
	$left = $p['left'];
	$late = (int) $p['late'];
	// Пилюля просроченных задач есть всегда (скрыта при нуле): скрипт перерисовывает её при смене статуса задачи.
	$out = sprintf(
		'<span class="due is-late" data-late-pill title="Просроченные задачи"%1$s>%2$s<span class="v-card">%3$d</span><span class="v-list">%4$s</span></span>',
		$late > 0 ? '' : ' hidden',
		office_icon( 'clock' ), // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		$late,
		esc_html( office_count( max( 1, $late ), 'просрочена', 'просрочены', 'просрочено' ) )
	);
	if ( '' === $p['due'] ) {
		return $out . '<span class="due due--none">без срока</span>';
	}
	// Вид по сроку, а не по статусу: у проекта «Готово» сигнал прячет CSS, и после смены статуса он возвращается без перезагрузки.
	$is_late = null !== $left && $left < 0;
	$is_soon = null !== $left && $left >= 0 && $left <= 14;
	if ( $is_late ) {
		$text = 'просрочено';
	} elseif ( $is_soon ) {
		$text = 0 === $left ? 'сегодня' : 'через ' . (int) $left . ' дн.';
	} else {
		$text = 'срок ' . office_short_date( $p['due'] );
	}
	return $out . sprintf(
		'<span class="due%1$s" title="%2$s">%3$s%4$s<span class="v-list">%5$s</span></span>',
		$is_late ? ' is-late' : ( $is_soon ? ' is-soon' : ' due--far' ),
		esc_attr( 'Срок проекта: ' . office_short_date( $p['due'] ) ),
		office_icon( 'calendar' ), // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		$is_soon ? '<span class="v-card">' . (int) $left . '</span>' : '',
		esc_html( $text )
	);
}

/**
 * Проект в списке «Все проекты»: одна разметка для карточки и строки списка, вид переключает CSS (`data-view` на `.pjs`).
 *
 * @param array<string,mixed> $p Проект.
 */
function office_project_item( array $p ): void {
	$id    = (int) $p['id'];
	$title = (string) $p['title'];
	?>
	<li class="pj" data-id="<?php echo (int) $id; ?>" data-color="<?php echo esc_attr( $p['color'] ); ?>" data-flag="<?php echo esc_attr( $p['flag'] ); ?>" data-title="<?php echo esc_attr( $title ); ?>" data-name="<?php echo esc_attr( mb_strtolower( $title ) ); ?>" data-order="<?php echo (int) $p['order']; ?>" data-done="<?php echo (int) $p['done']; ?>" data-total="<?php echo (int) $p['tasks']; ?>" data-late="<?php echo (int) $p['late']; ?>" data-unread="<?php echo (int) $p['unread']; ?>" data-left="<?php echo null === $p['left'] ? '' : (int) $p['left']; ?>">
		<div class="pj__r">
			<button class="pj__tg" type="button" data-tree-toggle aria-expanded="false" aria-controls="ptree-<?php echo (int) $id; ?>" aria-label="<?php echo esc_attr( 'Задачи проекта «' . $title . '»' ); ?>" title="Задачи проекта"><?php echo office_icon( 'chev-right', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
			<div class="pj__t">
				<?php echo office_project_color_btn( $p ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
				<a class="pj__n row__text" href="<?php echo esc_url( $p['url'] ); ?>"><?php echo esc_html( $title ); ?></a>
				<button class="pj__grip" type="button" data-project-grip aria-label="<?php echo esc_attr( 'Порядок проекта «' . $title . '»: Alt + ↑ / ↓' ); ?>" title="Перетащи, чтобы изменить порядок. С клавиатуры: Alt + ↑ / ↓"><?php echo office_icon( 'grip' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
			</div>
			<div class="pj__p" title="<?php echo esc_attr( sprintf( 'Сделано %d из %d', $p['done'], $p['tasks'] ) ); ?>">
				<span class="pj__lb">Выполнено</span>
				<span class="pj__c pj__c--card"><?php echo esc_html( sprintf( '%d из %d · %d%%', $p['done'], $p['tasks'], $p['pct'] ) ); ?></span>
				<span class="pj__c pj__c--list"><?php echo esc_html( $p['done'] . '/' . $p['tasks'] ); ?></span>
				<span class="bar" role="img" aria-label="<?php echo esc_attr( $p['pct'] . '% задач сделано' ); ?>"><i style="width:<?php echo (int) $p['pct']; ?>%"></i></span>
			</div>
			<div class="pj__m">
				<span class="pj__nw"><?php echo office_newc( (int) $p['unread'] ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></span>
				<span class="pj__d"><?php echo office_project_dues( $p ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></span>
			</div>
			<?php echo office_project_flag_btn( $p ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
		</div>
		<div class="ptree" id="ptree-<?php echo (int) $id; ?>" data-ptree hidden></div>
	</li>
	<?php
}

/**
 * Значок проекта в блоке «Проекты» на главной: иконка и число.
 *
 * @param string $kind  `late` (просрочено) или `new` (новые сообщения).
 * @param int    $n     Число.
 */
function office_home_badge( string $kind, int $n ): string {
	if ( $n <= 0 ) {
		return '';
	}
	$late  = 'late' === $kind;
	$label = ( $late ? 'Просрочено задач: ' : 'Новых сообщений: ' ) . $n;
	return sprintf(
		'<span class="hbadge hbadge--%1$s" role="img" aria-label="%2$s" title="%2$s">%3$s%4$d</span>',
		esc_attr( $kind ),
		esc_attr( $label ),
		office_icon( $late ? 'clock' : 'message' ), // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		$n
	);
}

/**
 * Проекты главной по группам статусов: Дедлайн, В работе, В очереди, Пауза, Без статуса. «Готово» не выводится, архивных проектов
 * в обзоре нет. Порядок внутри группы тот же, что на «Всех проектах»: группы проектов по порядку, внутри ручной порядок.
 *
 * @return array<string,list<array<string,mixed>>> Статус => проекты; пустые группы не входят.
 */
function office_home_project_groups(): array {
	$flat = office_projects_flat();
	$out  = array();
	foreach ( array( 'deadline', 'in_progress', 'queued', 'paused', 'none' ) as $status ) {
		$list = array_values( array_filter( $flat, static fn( $p ) => $status === $p['color'] ) );
		if ( $list ) {
			$out[ $status ] = $list;
		}
	}
	return $out;
}

/**
 * Проект в блоке «Проекты» на главной: точка статуса, название (вся строка ссылка), значки «просрочено» и «новые сообщения», полоса готовности.
 *
 * @param array<string,mixed> $p Проект.
 */
function office_project_home_item( array $p ): void {
	$id = (int) $p['id'];
	?>
	<li class="hp" data-id="<?php echo (int) $id; ?>" data-color="<?php echo esc_attr( $p['color'] ); ?>">
		<div class="hp__r">
			<span class="st-dot" data-status="<?php echo esc_attr( $p['color'] ); ?>" aria-hidden="true"></span>
			<a class="hp__n" href="<?php echo esc_url( $p['url'] ); ?>"><?php echo esc_html( $p['title'] ); ?></a>
			<?php echo office_home_badge( 'late', (int) $p['late'] ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
			<?php echo office_home_badge( 'new', (int) $p['unread'] ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
		</div>
		<span class="bar" role="img" aria-label="<?php echo esc_attr( $p['pct'] . '% задач сделано' ); ?>" title="<?php echo esc_attr( sprintf( 'Сделано %d из %d', $p['done'], $p['tasks'] ) ); ?>"><i style="width:<?php echo (int) $p['pct']; ?>%"></i></span>
	</li>
	<?php
}

/**
 * Кольцо из сегментов (SVG 76 × 76). Сегменты — пары «цвет (CSS), число». Без чисел остаётся только подложка.
 *
 * @param list<array{0:string,1:int}> $segments Сегменты по часовой стрелке от верха.
 * @param string                      $center   Число в середине (у «Проектов»).
 */
function office_donut( array $segments, string $center = '' ): string {
	$r     = 30;
	$c     = 2 * M_PI * $r;
	$all   = array_sum( array_column( $segments, 1 ) );
	$parts = '<circle cx="38" cy="38" r="30" stroke="var(--lane-2)"/>';
	$off   = 0.0;
	foreach ( $segments as [ $color, $n ] ) {
		if ( $n <= 0 || $all <= 0 ) {
			continue;
		}
		$len    = $c * $n / $all;
		$parts .= sprintf( '<circle cx="38" cy="38" r="30" stroke="%s" stroke-dasharray="%.1f %.1f" stroke-dashoffset="%.1f"/>', esc_attr( $color ), $len, $c, -$off );
		$off   += $len;
	}
	$text = '' === $center ? '' : sprintf( '<text x="38" y="44" text-anchor="middle" font-size="18" font-weight="500" fill="var(--ink)" font-family="Jost,sans-serif">%s</text>', esc_html( $center ) );
	return '<svg class="donut" viewBox="0 0 76 76" aria-hidden="true"><g transform="rotate(-90 38 38)" fill="none" stroke-width="9">' . $parts . '</g>' . $text . '</svg>';
}

