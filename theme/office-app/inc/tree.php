<?php
/**
 * Вывод дерева: строка задачи, секция направления, меню статуса.
 * Та же разметка клонируется скриптами из <template>, поэтому строится одними функциями.
 *
 * @package Office\App
 */

defined( 'ABSPATH' ) || exit;

const OFFICE_APP_FLAGS = array(
	'urgent'    => 'Важное и срочное',
	'important' => 'Важное',
	'none'      => 'Без метки',
);

/**
 * Метка текстом: «Важное», «Важное и срочное»; у задачи без метки — «Метка», её видно только при наведении.
 *
 * @param string $flag Метка: urgent, important или none.
 */
function office_flag_mark( string $flag ): string {
	$flag = isset( OFFICE_APP_FLAGS[ $flag ] ) ? $flag : 'none';
	return sprintf(
		'<span class="flag-mark" data-flag="%s">%s</span>',
		esc_attr( $flag ),
		esc_html( 'none' === $flag ? 'Метка' : OFFICE_APP_FLAGS[ $flag ] )
	);
}

/**
 * Пустой узел для шаблонов скриптов.
 *
 * @param int $depth Глубина.
 * @return array<string,mixed>
 */
function office_blank_node( int $depth ): array {
	return array(
		'id'            => 0,
		'parent_id'     => 0,
		'depth'         => $depth,
		'title'         => '',
		'status'        => $depth >= 2 ? 'none' : null,
		'flag'          => $depth >= 2 ? 'none' : null,
		'url'           => '#',
		'client_hidden' => false,
		'pinned'        => false,
		'due_on'        => null,
		'comments'      => array(
			'total'  => 0,
			'unread' => 0,
			'below'  => 0,
		),
		'checklist'     => array(
			'done'  => 0,
			'total' => 0,
		),
		'subtasks'      => array(
			'done'  => 0,
			'total' => 0,
		),
		'children'      => array(),
	);
}

/**
 * Значок «скрыто от клиентов»: стоит в разметке всегда, показывается стилем, когда узел или его предок скрыт (data-client-hidden
 * на узле, на секции направления или data-client-closed на экране задачи).
 */
function office_hide_mark(): string {
	return '<span class="hide-mark" data-hide-mark role="img" aria-label="Скрыто от клиентов" title="Скрыто от клиентов">' . office_icon( 'eye-off', 'icon--sm' ) . '</span>';
}

/**
 * Строка задачи или подзадачи. Если $nest и есть дети — раскрывающийся узел со вложенным списком.
 *
 * @param array<string,mixed> $node    Узел из Nodes::tree() или Nodes::branch().
 * @param bool                $nest    Выводить подзадачи.
 * @param bool                $to_list Кнопка «В чек-лист проекта» (экран проекта, только команде).
 * @param bool                $due     Колонка срока (дерево на экране проекта; клиенту срок не приходит, колонка пуста).
 */
function office_tree_row( array $node, bool $nest = true, bool $to_list = false, bool $due = false ): void {
	$id       = (int) $node['id'];
	$status   = (string) $node['status'];
	$flag     = (string) $node['flag'];
	$label    = OFFICE_APP_STATUSES[ $status ] ?? OFFICE_APP_STATUSES['none'];
	$children = $nest ? $node['children'] : array();
	$check    = $node['checklist'];
	$tag      = $children ? 'summary' : 'div';

	$pinned     = ! empty( $node['pinned'] );
	$preview    = (string) ( $node['preview'] ?? '' );
	$flag_label = OFFICE_APP_FLAGS[ $flag ] ?? OFFICE_APP_FLAGS['none'];

	printf( '<li data-id="%d" data-status="%s" data-flag="%s"%s%s>', (int) $id, esc_attr( $status ), esc_attr( $flag ), ! empty( $node['client_hidden'] ) ? ' data-client-hidden' : '', $pinned ? ' data-pinned' : '' );
	if ( $children ) {
		echo '<details class="tnode">';
	}

	printf( '<%s class="row row--task trow%s"%s>', $tag, office_talk_is_new( $node ) ? ' is-new' : '', 'done' === $status ? ' data-done' : '' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- имя тега из двух вариантов.
	printf(
		'<span class="grip" data-grip="%d" title="Перетащи, чтобы изменить порядок. С клавиатуры: Alt + ↑ / ↓">%s</span>',
		(int) ( $node['parent_id'] ?? 0 ),
		office_icon( 'grip' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	printf(
		'<button class="st-btn" type="button" data-status-btn aria-haspopup="menu" aria-label="%s" title="%s"><span class="st-dot" data-status="%s"></span></button>',
		esc_attr( 'Статус: ' . $label . '. Изменить' ),
		esc_attr( $label ),
		esc_attr( $status )
	);
	printf( '<span class="row__title"><a class="row__text" href="%s" data-title>%s</a>', esc_url( $node['url'] ), esc_html( $node['title'] ) );
	echo office_hide_mark(); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	if ( '' !== $preview ) {
		printf(
			'<button class="row__peek" type="button" data-peek-btn aria-label="%s" aria-haspopup="true">%s</button>',
			esc_attr( 'Начало поста: ' . $node['title'] ),
			office_icon( 'info', 'icon--sm' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		);
	}
	echo '<span class="twist">' . ( $children ? office_icon( 'chev-right', 'icon--sm' ) : '' ) . '</span></span>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped

	if ( $due ) {
		$due_on = (string) ( $node['due_on'] ?? '' );
		$past   = '' !== $due_on && $due_on < wp_date( 'Y-m-d' );
		$day    = office_day_label( $due_on );
		printf(
			'<span class="row__sub row__sub--due" data-due%s%s>%s%s</span>',
			$past ? ' data-past' : '',
			'' !== $day ? ' title="' . esc_attr( ( $past && 'done' !== $status ? 'Срок прошёл: ' : 'Срок: ' ) . $day ) . '"' : '',
			'' !== $day ? office_icon( 'calendar', 'icon--sm' ) : '', // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
			esc_html( $day )
		);
	}

	echo '<span class="row__sub row__sub--check"';
	if ( $check['total'] > 0 ) {
		$pct = round( 100 * $check['done'] / $check['total'], 2 );
		printf(
			' title="%s"><span class="progress progress--mini"><span class="progress__bar" style="width:%s%%"></span></span>%d/%d',
			esc_attr( sprintf( 'Чек-лист: %d из %d', $check['done'], $check['total'] ) ),
			esc_attr( (string) $pct ),
			(int) $check['done'],
			(int) $check['total']
		);
	} else {
		echo '>';
	}
	echo '</span>';

	$notes = (int) ( $node['notes'] ?? 0 );
	printf(
		'<span class="row__sub row__sub--notes" data-notes%s>%s%s</span>',
		$notes > 0 ? ' title="' . esc_attr( 'Постов: ' . $notes ) . '"' : '',
		$notes > 0 ? office_icon( 'note', 'icon--sm' ) : '', // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		$notes > 0 ? (int) $notes : ''
	);

	echo office_talk_pill( $node ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped

	printf(
		'<button class="row__flag" type="button" data-flag-btn data-flag-slot aria-haspopup="menu" aria-label="%1$s" title="%2$s">%3$s</button>',
		esc_attr( 'Метка: ' . $flag_label . '. Изменить' ),
		esc_attr( $flag_label ),
		office_flag_mark( $flag ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);

	if ( $to_list && office_can_manage() ) {
		printf(
			'<button class="icon-btn icon-btn--sm row__tolist" type="button" data-row-list aria-label="%s" title="В чек-лист проекта">%s</button>',
			esc_attr( '' !== (string) $node['title'] ? 'В чек-лист проекта: ' . $node['title'] : 'В чек-лист проекта' ),
			office_icon( 'list' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		);
	}

	printf(
		'<button class="icon-btn icon-btn--sm row__pin" type="button" data-row-pin aria-pressed="%s" aria-label="%s" title="%s">%s</button>',
		$pinned ? 'true' : 'false',
		esc_attr( ( $pinned ? 'Открепить' : 'Закрепить' ) . ( '' !== (string) $node['title'] ? ': ' . $node['title'] : '' ) ),
		$pinned ? 'Открепить' : 'Закрепить',
		office_icon( 'pin' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);

	printf(
		'<button class="icon-btn icon-btn--sm row__archive" type="button" data-row-archive aria-label="%s" title="В архив">%s</button>',
		esc_attr( '' !== (string) $node['title'] ? 'В архив: ' . $node['title'] : 'В архив' ),
		office_icon( 'archive' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);

	printf( '</%s>', $tag ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped

	if ( '' !== $preview ) {
		echo '<template data-peek>' . $preview . '</template>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- HTML поста очищен Sanitizer при сохранении и в preview().
	}

	if ( $children ) {
		printf( '<ul data-list data-parent="%d">', (int) $id );
		foreach ( $children as $child ) {
			office_tree_row( $child, true, $to_list, $due );
		}
		echo '</ul></details>';
	}
	echo '</li>';
}

/**
 * Срок задачи для строки проекта: пилюля с часами. «Скоро» (сегодня и завтра) и «просрочено» видны всегда, остальные
 * сроки — при наведении. У задачи «Готово» подсветку снимает стиль по `data-status` у строки.
 *
 * @param string|null $due    Срок ГГГГ-ММ-ДД.
 * @param string      $status Статус задачи.
 */
function office_due_chip( ?string $due, string $status ): string {
	if ( ! $due || ! preg_match( '/^\d{4}-\d{2}-\d{2}$/', $due ) ) {
		return '';
	}
	$today = wp_date( 'Y-m-d' );
	$past  = $due < $today;
	$soon  = ! $past && $due <= gmdate( 'Y-m-d', strtotime( $today . ' 00:00:00 UTC' ) + DAY_IN_SECONDS );
	$word  = office_day_label( $due );
	$label = in_array( $word, array( 'сегодня', 'завтра' ), true ) ? $word : office_short_date( $due );
	return sprintf(
		'<span class="due tr__h tr__d%s" data-due%s data-day="%s" title="%s">%s%s</span>',
		$past ? ' is-late' : ( $soon ? ' is-soon' : '' ),
		$past ? ' data-past' : '',
		esc_attr( $word ),
		esc_attr( ( $past && 'done' !== $status ? 'Срок прошёл: ' : 'Срок: ' ) . $word ),
		office_icon( 'clock', 'icon--sm' ),
		esc_html( $label )
	);
}

/**
 * Какие задачи стоят в календаре: один запрос на страницу (то же правило, что у блока «В календаре» экрана задачи).
 *
 * @param int $id Задача.
 * @return array{blocks:int,next:?string}|null
 */
function office_planned_info( int $id ): ?array {
	static $data = null;
	if ( null === $data ) {
		$data = office_can_manage() ? Office\Core\Blocks::planned_nodes( get_current_user_id() ) : array( 'nodes' => array() );
	}
	return $data['nodes'][ $id ] ?? null;
}

/**
 * Ссылка «В календаре» рядом с кнопкой «Запланировать»: видна, когда у задачи есть блок; `tree.js` и `project.js`
 * переключают её при смене блоков.
 *
 * @param int    $id    Задача.
 * @param string $title Название.
 */
function office_planned_link( int $id, string $title ): void {
	$info = office_planned_info( $id );
	$next = $info['next'] ?? null;
	$when = $next ? office_short_date( $next ) : '';
	$more = ( $info['blocks'] ?? 0 ) > 1 ? ' и ещё ' . ( $info['blocks'] - 1 ) : '';
	printf(
		'<a class="tr__plan tr__plan--on" href="%1$s" data-plan-link%2$s title="%3$s" aria-label="%4$s">%5$s<span class="tr__plan-t">В календаре</span><span class="tr__plan-d">%6$s</span></a>',
		esc_url( home_url( '/calendar/' ) ),
		$info ? '' : ' hidden',
		esc_attr( 'В календаре' . ( $when ? ' · ' . $when . $more : '' ) ),
		esc_attr( 'В календаре: «' . $title . '»' . ( $when ? ', ' . $when . $more : '' ) . '. Открыть календарь' ),
		office_icon( 'calendar', 'icon--sm' ), // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		esc_html( $when ? '· ' . $when : '' )
	);
}

/**
 * Строка задачи или подзадачи на экране проекта (макет `project.*`): ручка, статус, название, закрепление, стрелка
 * подзадач, справа сжатая группа — счётчики, значок «Скрыто от клиентов», срок, «N новых», метка — и меню «…».
 * Разметка и атрибуты те же, что у `office_tree_row()`, поэтому дерево (`tree.js`) работает с обеими.
 *
 * @param array<string,mixed> $node Узел из Nodes::tree().
 */
function office_task_row( array $node ): void {
	$id       = (int) $node['id'];
	$status   = (string) $node['status'];
	$flag     = (string) $node['flag'];
	$label    = OFFICE_APP_STATUSES[ $status ] ?? OFFICE_APP_STATUSES['none'];
	$children = $node['children'];
	$check    = $node['checklist'];
	$subs     = $node['subtasks'];
	$tag      = $children ? 'summary' : 'div';
	$pinned   = ! empty( $node['pinned'] );
	$preview  = (string) ( $node['preview'] ?? '' );
	$title    = (string) $node['title'];
	$small    = (int) $node['depth'] > 2;

	printf( '<li%s data-id="%d" data-status="%s" data-flag="%s"%s%s>', $small ? ' class="tr--s"' : '', (int) $id, esc_attr( $status ), esc_attr( $flag ), ! empty( $node['client_hidden'] ) ? ' data-client-hidden' : '', $pinned ? ' data-pinned' : '' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	if ( $children ) {
		echo '<details class="tnode">';
	}
	printf( '<%s class="tr__r%s"%s>', $tag, office_talk_is_new( $node ) ? ' is-new' : '', 'done' === $status ? ' data-done' : '' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- имя тега из двух вариантов.
	printf(
		'<button class="tr__grip" type="button" data-grip="%d" aria-label="%s" title="Перетащи, чтобы изменить порядок. С клавиатуры: Alt + ↑ / ↓">%s</button>',
		(int) ( $node['parent_id'] ?? 0 ),
		esc_attr( '' !== $title ? 'Порядок: «' . $title . '». Alt + ↑ / ↓' : 'Порядок. Alt + ↑ / ↓' ),
		office_icon( 'grip' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	printf(
		'<button class="st-btn" type="button" data-status-btn aria-haspopup="menu" aria-label="%s" title="%s"><span class="st-dot" data-status="%s"></span></button>',
		esc_attr( 'Статус: ' . $label . '. Изменить' ),
		esc_attr( $label ),
		esc_attr( $status )
	);
	printf( '<span class="tr__tt"><a class="tr__t" href="%s" data-title>%s</a>', esc_url( $node['url'] ), esc_html( $title ) );
	printf(
		'<span class="tr__pin" data-pin-mark role="img" aria-label="Закреплено" title="Закреплено"%s>%s</span>',
		$pinned ? '' : ' hidden',
		office_icon( 'pin', 'icon--sm' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	if ( '' !== $preview ) {
		printf(
			'<button class="row__peek tr__peek" type="button" data-peek-btn aria-label="%s" aria-haspopup="true">%s</button>',
			esc_attr( 'Начало поста: ' . $title ),
			office_icon( 'info', 'icon--sm' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		);
	}
	echo '<span class="twist tr__tw">' . ( $children ? office_icon( 'chev-right', 'icon--sm' ) : '' ) . '</span>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	printf(
		'<button class="row__flag tr__f" type="button" data-flag-btn data-flag-slot aria-haspopup="menu" aria-label="%1$s" title="%2$s">%3$s</button>',
		esc_attr( 'Метка: ' . ( OFFICE_APP_FLAGS[ $flag ] ?? OFFICE_APP_FLAGS['none'] ) . '. Изменить' ),
		esc_attr( OFFICE_APP_FLAGS[ $flag ] ?? OFFICE_APP_FLAGS['none'] ),
		office_flag_mark( $flag ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	printf(
		'<button class="tr__plan" type="button" data-row-plan aria-label="%1$s"%3$s>%2$s<span class="tr__plan-t">Запланировать</span></button>',
		esc_attr( '' !== $title ? 'Запланировать «' . $title . '»' : 'Запланировать' ),
		office_icon( 'calendar', 'icon--sm' ), // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		null !== office_planned_info( $id ) ? ' hidden' : ''
	);
	office_planned_link( $id, $title );
	echo '</span>';
	echo '<span class="tr__sp"></span><span class="tr__m">';

	echo '<span class="due tr__h tr__c row__sub--check" data-row-check';
	if ( $check['total'] > 0 ) {
		printf( ' title="%s">%s%d/%d</span>', esc_attr( sprintf( 'Чек-лист: %d из %d', $check['done'], $check['total'] ) ), office_icon( 'list', 'icon--sm' ), (int) $check['done'], (int) $check['total'] ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	} else {
		echo ' hidden></span>';
	}
	echo '<span class="due tr__h tr__s" data-row-subs';
	if ( $subs['total'] > 0 ) {
		printf( ' title="%s">%s%d/%d</span>', esc_attr( sprintf( 'Подзадачи: готово %d из %d', $subs['done'], $subs['total'] ) ), office_icon( 'list-tree', 'icon--sm' ), (int) $subs['done'], (int) $subs['total'] ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	} else {
		echo ' hidden></span>';
	}
	echo office_hide_mark(); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	echo office_due_chip( $node['due_on'] ?? null, $status ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	echo office_talk_pill( $node ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	echo '</span>';
	printf(
		'<button class="icon-btn icon-btn--sm tr__more" type="button" data-row-menu aria-haspopup="menu" aria-expanded="false" aria-label="%s" title="Действия">%s</button>',
		esc_attr( '' !== $title ? 'Действия с задачей «' . $title . '»' : 'Действия с задачей' ),
		office_icon( 'more' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	printf( '</%s>', $tag ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped

	if ( '' !== $preview ) {
		echo '<template data-peek>' . $preview . '</template>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- HTML поста очищен Sanitizer при сохранении и в preview().
	}
	if ( $children ) {
		printf( '<ul class="tr__sub" data-list data-parent="%d">', (int) $id );
		foreach ( $children as $child ) {
			office_task_row( $child );
		}
		echo '</ul></details>';
	}
	echo '</li>';
}

/**
 * Строка подзадачи в правой колонке задачи (макет `task.*`): ручка при наведении, статус, название, булавка у закреплённой,
 * значок «Скрыто от клиентов», «N новых», метка текстом (только если задана) и меню «…» (Закрепить, Запланировать, Выше,
 * Ниже, В архив). Атрибуты те же, что у `office_task_row()`, поэтому дерево (`tree.js`) работает и с ней.
 *
 * @param array<string,mixed> $node Узел из Nodes::branch().
 */
function office_sub_row( array $node ): void {
	$id     = (int) $node['id'];
	$status = (string) $node['status'];
	$flag   = (string) $node['flag'];
	$label  = OFFICE_APP_STATUSES[ $status ] ?? OFFICE_APP_STATUSES['none'];
	$pinned = ! empty( $node['pinned'] );
	$title  = (string) $node['title'];
	printf( '<li class="sub" data-id="%d" data-status="%s" data-flag="%s"%s%s>', (int) $id, esc_attr( $status ), esc_attr( $flag ), ! empty( $node['client_hidden'] ) ? ' data-client-hidden' : '', $pinned ? ' data-pinned' : '' );
	printf( '<div class="tr__r sub__r%s"%s>', office_talk_is_new( $node ) ? ' is-new' : '', 'done' === $status ? ' data-done' : '' );
	printf(
		'<button class="tr__grip" type="button" data-grip="%d" aria-label="%s" title="Перетащи, чтобы изменить порядок. С клавиатуры: Alt + ↑ / ↓">%s</button>',
		(int) ( $node['parent_id'] ?? 0 ),
		esc_attr( '' !== $title ? 'Порядок: «' . $title . '». Alt + ↑ / ↓' : 'Порядок. Alt + ↑ / ↓' ),
		office_icon( 'grip' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	printf(
		'<button class="st-btn" type="button" data-status-btn aria-haspopup="menu" aria-label="%s" title="%s"><span class="st-dot" data-status="%s"></span></button>',
		esc_attr( 'Статус: ' . $label . '. Изменить' ),
		esc_attr( $label ),
		esc_attr( $status )
	);
	printf( '<span class="sub__x"><a class="sub__t" href="%s" data-title>%s</a>', esc_url( $node['url'] ), esc_html( $title ) );
	printf(
		'<span class="tr__pin" data-pin-mark role="img" aria-label="Закреплена" title="Закреплена"%s>%s</span>',
		$pinned ? '' : ' hidden',
		office_icon( 'pin', 'icon--sm' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	echo office_hide_mark(); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	echo '</span>';
	echo office_talk_pill( $node ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	printf(
		'<button class="row__flag sub__f" type="button" data-flag-btn data-flag-slot aria-haspopup="menu" aria-label="%1$s" title="%2$s">%3$s</button>',
		esc_attr( 'Метка: ' . ( OFFICE_APP_FLAGS[ $flag ] ?? OFFICE_APP_FLAGS['none'] ) . '. Изменить' ),
		esc_attr( OFFICE_APP_FLAGS[ $flag ] ?? OFFICE_APP_FLAGS['none'] ),
		office_flag_mark( $flag ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	printf(
		'<button class="icon-btn icon-btn--sm sub__m" type="button" data-row-menu aria-haspopup="menu" aria-expanded="false" aria-label="%s" title="Действия">%s</button>',
		esc_attr( '' !== $title ? 'Действия с подзадачей «' . $title . '»' : 'Действия с подзадачей' ),
		office_icon( 'more' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	echo '</div></li>';
}

/**
 * Карточка направления (макет `project.*`): заголовок с названием и стрелкой свёртывания, значок «Скрыто от клиентов»,
 * прогресс «готово / всего», меню «…» и ручка; внутри задачи и строка «Новая задача».
 *
 * @param array<string,mixed> $dir Направление из Nodes::tree().
 */
function office_direction( array $dir ): void {
	$id    = (int) $dir['id'];
	$title = (string) $dir['title'];
	$tasks = $dir['children'];
	$done  = count( array_filter( $tasks, static fn( $t ) => 'done' === $t['status'] ) );
	$all   = count( $tasks );
	$pct   = $all ? round( 100 * $done / $all, 2 ) : 0;
	?>
	<section class="dir" id="d<?php echo (int) $id; ?>" data-dir="<?php echo (int) $id; ?>"<?php echo ! empty( $dir['client_hidden'] ) ? ' data-client-hidden' : ''; ?><?php echo ! empty( $dir['implicit'] ) ? ' data-implicit' : ''; ?> aria-labelledby="d<?php echo (int) $id; ?>-title">
		<div class="dir__h">
			<div class="dir__t" data-dir-head>
				<h2 class="dir__n" id="d<?php echo (int) $id; ?>-title" data-dir-title><?php echo esc_html( $title ); ?></h2>
				<button class="dir__tog" type="button" data-dir-toggle aria-expanded="true" aria-controls="d<?php echo (int) $id; ?>-list" aria-label="<?php echo esc_attr( 'Свернуть направление «' . $title . '»' ); ?>" title="Свернуть"><?php echo office_icon( 'chev-down', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
			</div>
			<?php echo office_hide_mark(); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
			<?php echo office_new_pill( office_dir_unread( $dir ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
			<span class="dir__p" data-dir-meta title="<?php echo esc_attr( sprintf( 'Готово %d из %d', $done, $all ) ); ?>"><span class="bar"><i style="width:<?php echo esc_attr( (string) $pct ); ?>%"></i></span><b data-dir-count><?php echo (int) $done; ?>/<?php echo (int) $all; ?></b></span>
			<details class="menu menu--end">
				<summary class="icon-btn icon-btn--sm" aria-label="<?php echo esc_attr( 'Действия с направлением «' . $title . '»' ); ?>" title="Действия с направлением"><?php echo office_icon( 'more' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></summary>
				<div class="menu__list">
					<button class="menu__item" type="button" data-task-new><?php echo office_icon( 'plus' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Новая задача</button>
					<button class="menu__item" type="button" data-dir-side><?php echo office_icon( 'arrow' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?><span data-dir-side-label><?php echo ! empty( $dir['dir_col'] ) ? 'В левую колонку' : 'В правую колонку'; ?></span></button>
					<button class="menu__item" type="button" data-dir-rename><?php echo office_icon( 'pencil' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Переименовать</button>
					<button class="menu__item" type="button" data-dir-hide><?php echo office_icon( 'eye-off' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Скрыть от клиентов</button>
					<button class="menu__item" type="button" data-dir-show><?php echo office_icon( 'eye' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Показать клиентам</button>
					<button class="menu__item" type="button" data-dir-io aria-haspopup="menu"><?php echo office_icon( 'import' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Импорт и экспорт</button>
					<button class="menu__item menu__item--gap" type="button" data-dir-archive><?php echo office_icon( 'archive' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Отправить в архив</button>
				</div>
			</details>
			<button class="dir__grip" type="button" data-dir-grip aria-label="<?php echo esc_attr( 'Порядок направления «' . $title . '»: Alt + ↑ / ↓, Alt + ← / →' ); ?>" title="Перетащи, чтобы изменить порядок. С клавиатуры: Alt + стрелки"><?php echo office_icon( 'grip' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
		</div>
		<div class="dir__b">
			<ul class="tree dir__l" id="d<?php echo (int) $id; ?>-list" data-list data-parent="<?php echo (int) $id; ?>" data-sort-group="tasks">
				<?php
				foreach ( $tasks as $task ) {
					office_task_row( $task );
				}
				?>
			</ul>
			<form class="addf" data-add data-parent="<?php echo (int) $id; ?>">
				<?php echo office_icon( 'plus', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
				<input type="text" name="title" maxlength="255" autocomplete="off" placeholder="Новая задача" aria-label="<?php echo esc_attr( 'Новая задача в направлении «' . $title . '»' ); ?>">
				<kbd>Enter</kbd>
			</form>
		</div>
	</section>
	<?php
}

/**
 * Общее меню статуса и метки для строк дерева. Одно на страницу, скрипт ставит его к нажатому кружку.
 */
function office_status_menu(): void {
	echo '<div class="menu__list status-menu" role="menu" aria-label="Статус и метка" hidden data-status-menu>';
	foreach ( OFFICE_APP_STATUSES as $key => $label ) {
		printf(
			'<button class="menu__item" type="button" role="menuitemradio" aria-checked="false" data-set-status="%1$s"><span class="st-dot" data-status="%1$s"></span>%2$s%3$s</button>',
			esc_attr( $key ),
			esc_html( $label ),
			office_icon( 'check', 'icon--current' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		);
	}
	$first = true;
	foreach ( OFFICE_APP_FLAGS as $key => $label ) {
		printf(
			'<button class="menu__item%4$s" type="button" role="menuitemradio" aria-checked="false" data-set-flag="%1$s">%2$s%3$s</button>',
			esc_attr( $key ),
			esc_html( $label ),
			office_icon( 'check', 'icon--current' ), // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
			$first ? ' menu__item--gap' : ''
		);
		$first = false;
	}
	echo '</div>';
}

/**
 * Число со словом «задача».
 *
 * @param int $n Число.
 */
function office_tasks_word( int $n ): string {
	return office_count( $n, 'задача', 'задачи', 'задач' );
}

/**
 * Задачи всех направлений (глубина 2).
 *
 * @param list<array<string,mixed>> $directions Направления из Nodes::tree().
 */
function office_count_tasks( array $directions ): int {
	return array_sum( array_map( static fn( $d ) => count( $d['children'] ), $directions ) );
}
