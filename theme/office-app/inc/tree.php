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
		'<button class="row__flag" type="button" data-flag-btn data-flag-slot aria-haspopup="menu" aria-label="%1$s" title="%2$s"><svg class="icon icon--sm flag" data-flag="%3$s" aria-hidden="true"><use href="#i-flag"/></svg></button>',
		esc_attr( 'Метка: ' . $flag_label . '. Изменить' ),
		esc_attr( $flag_label ),
		esc_attr( isset( OFFICE_APP_FLAGS[ $flag ] ) ? $flag : 'none' )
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
 * Секция направления: заголовок с меню и перетаскиванием, задачи, строка добавления.
 *
 * @param array<string,mixed> $dir Направление из Nodes::tree().
 */
function office_direction( array $dir ): void {
	$id    = (int) $dir['id'];
	$title = (string) $dir['title'];
	$tasks = $dir['children'];
	$done  = count( array_filter( $tasks, static fn( $t ) => 'done' === $t['status'] ) );
	?>
	<section class="group dcard" id="d<?php echo (int) $id; ?>" data-dir="<?php echo (int) $id; ?>"<?php echo ! empty( $dir['client_hidden'] ) ? ' data-client-hidden' : ''; ?> aria-labelledby="d<?php echo (int) $id; ?>-title">
		<div class="dcard__head">
			<button class="icon-btn icon-btn--sm dcard__toggle" type="button" data-dir-toggle aria-expanded="true" aria-controls="d<?php echo (int) $id; ?>-list" aria-label="<?php echo esc_attr( 'Свернуть группу «' . $title . '»' ); ?>" title="Свернуть"><?php echo office_icon( 'chev-down', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
			<h2 class="section-title" id="d<?php echo (int) $id; ?>-title" data-dir-title><?php echo esc_html( $title ); ?></h2>
			<span class="dcard__count" data-dir-count><?php echo count( $tasks ); ?></span>
			<?php echo office_hide_mark(); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
			<?php echo office_new_pill( office_dir_unread( $dir ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
			<span class="block__meta" data-dir-meta><?php echo $done ? esc_html( office_count( $done, 'готова', 'готовы', 'готовы' ) ) : ''; ?></span>
			<details class="menu menu--end">
				<summary class="icon-btn icon-btn--sm" aria-label="<?php echo esc_attr( 'Действия с группой «' . $title . '»' ); ?>" title="Действия с группой"><?php echo office_icon( 'more' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></summary>
				<div class="menu__list">
					<button class="menu__item" type="button" data-task-new><?php echo office_icon( 'plus' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Новая задача</button>
					<button class="menu__item" type="button" data-dir-rename><?php echo office_icon( 'pencil' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Переименовать</button>
					<button class="menu__item" type="button" data-dir-hide><?php echo office_icon( 'eye-off' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Скрыть от клиентов</button>
					<button class="menu__item" type="button" data-dir-show><?php echo office_icon( 'eye' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Показать клиентам</button>
					<button class="menu__item" type="button" data-export-mode="structure"><?php echo office_icon( 'copy' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Копировать как Markdown: структура</button>
					<button class="menu__item" type="button" data-export-mode="full"><?php echo office_icon( 'copy' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Копировать как Markdown: полностью</button>
					<button class="menu__item" type="button" data-import><?php echo office_icon( 'import' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Импорт из Markdown</button>
					<button class="menu__item menu__item--gap" type="button" data-dir-archive><?php echo office_icon( 'archive' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Отправить в архив</button>
				</div>
			</details>
			<button class="grip grip--btn" type="button" data-dir-grip aria-label="<?php echo esc_attr( 'Порядок группы «' . $title . '»: Alt + ↑ / ↓' ); ?>" title="Перетащи, чтобы изменить порядок групп. С клавиатуры: Alt + ↑ / ↓"><?php echo office_icon( 'grip' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
		</div>
		<ul class="tree" id="d<?php echo (int) $id; ?>-list" data-list data-parent="<?php echo (int) $id; ?>" data-sort-group="tasks">
			<?php
			foreach ( $tasks as $task ) {
				office_tree_row( $task, true, true, true );
			}
			?>
		</ul>
		<form class="add-row" data-add data-parent="<?php echo (int) $id; ?>"<?php echo $tasks ? ' hidden' : ''; ?>>
			<?php echo office_icon( 'plus', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
			<input type="text" name="title" maxlength="255" autocomplete="off" placeholder="Название новой задачи" aria-label="<?php echo esc_attr( 'Новая задача в группе «' . $title . '»' ); ?>">
			<span class="add-row__hint">Enter</span>
		</form>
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
			'<button class="menu__item%4$s" type="button" role="menuitemradio" aria-checked="false" data-set-flag="%1$s"><svg class="icon icon--sm flag" data-flag="%1$s" aria-hidden="true"><use href="#i-flag"/></svg>%2$s%3$s</button>',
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
