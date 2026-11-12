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
		'id'        => 0,
		'parent_id' => 0,
		'depth'     => $depth,
		'title'     => '',
		'status'    => $depth >= 2 ? 'none' : null,
		'flag'      => $depth >= 2 ? 'none' : null,
		'url'       => '#',
		'checklist' => array(
			'done'  => 0,
			'total' => 0,
		),
		'subtasks'  => array(
			'done'  => 0,
			'total' => 0,
		),
		'children'  => array(),
	);
}

/**
 * Строка задачи или подзадачи. Если $nest и есть дети — раскрывающийся узел со вложенным списком.
 *
 * @param array<string,mixed> $node Узел из Nodes::tree() или Nodes::branch().
 * @param bool                $nest Выводить подзадачи.
 */
function office_tree_row( array $node, bool $nest = true ): void {
	$id       = (int) $node['id'];
	$status   = (string) $node['status'];
	$flag     = (string) $node['flag'];
	$label    = OFFICE_APP_STATUSES[ $status ] ?? OFFICE_APP_STATUSES['none'];
	$children = $nest ? $node['children'] : array();
	$check    = $node['checklist'];
	$subs     = $node['subtasks'];
	$tag      = $children ? 'summary' : 'div';

	printf( '<li data-id="%d" data-status="%s" data-flag="%s">', (int) $id, esc_attr( $status ), esc_attr( $flag ) );
	if ( $children ) {
		echo '<details class="tnode">';
	}

	printf( '<%s class="row row--task trow"%s>', $tag, 'done' === $status ? ' data-done' : '' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- имя тега из двух вариантов.
	printf(
		'<span class="grip" data-grip="%d" title="Перетащи, чтобы изменить порядок. С клавиатуры: Alt + ↑ / ↓">%s</span>',
		(int) ( $node['parent_id'] ?? 0 ),
		office_icon( 'grip' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	echo '<span class="twist">' . ( $children ? office_icon( 'chev-right', 'icon--sm' ) : '' ) . '</span>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	printf(
		'<button class="st-btn" type="button" data-status-btn aria-haspopup="menu" aria-label="%s" title="%s"><span class="st-dot" data-status="%s"></span></button>',
		esc_attr( 'Статус: ' . $label . '. Изменить' ),
		esc_attr( $label ),
		esc_attr( $status )
	);
	printf( '<a class="row__text" href="%s" data-title>%s</a>', esc_url( $node['url'] ), esc_html( $node['title'] ) );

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

	echo '<span class="row__sub row__sub--tree" data-subs';
	if ( $subs['total'] > 0 ) {
		printf(
			' title="%s">%s%d/%d',
			esc_attr( sprintf( 'Подзадачи: готово %d из %d', $subs['done'], $subs['total'] ) ),
			office_icon( 'list-tree', 'icon--sm' ), // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
			(int) $subs['done'],
			(int) $subs['total']
		);
	} else {
		echo '>';
	}
	echo '</span>';

	echo '<span class="row__flag" data-flag-slot>';
	if ( 'none' !== $flag && isset( OFFICE_APP_FLAGS[ $flag ] ) ) {
		printf(
			'<svg class="icon icon--sm flag" data-flag="%1$s" role="img" aria-label="%2$s"><title>%2$s</title><use href="#i-flag"/></svg>',
			esc_attr( $flag ),
			esc_attr( OFFICE_APP_FLAGS[ $flag ] )
		);
	}
	echo '</span>';

	printf( '</%s>', $tag ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped

	if ( $children ) {
		printf( '<ul data-list data-parent="%d">', (int) $id );
		foreach ( $children as $child ) {
			office_tree_row( $child, true );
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
	<section class="group" id="d<?php echo (int) $id; ?>" data-dir="<?php echo (int) $id; ?>" aria-labelledby="d<?php echo (int) $id; ?>-title">
		<div class="block__head">
			<h2 class="section-title" id="d<?php echo (int) $id; ?>-title"><span class="section-title__text" data-dir-title><?php echo esc_html( $title ); ?></span> <span class="count" data-dir-count><?php echo count( $tasks ); ?></span></h2>
			<span class="block__meta" data-dir-meta><?php echo $done ? esc_html( office_count( $done, 'готова', 'готовы', 'готовы' ) ) : ''; ?></span>
			<details class="menu menu--end">
				<summary class="icon-btn icon-btn--sm" aria-label="<?php echo esc_attr( 'Действия с направлением «' . $title . '»' ); ?>" title="Действия с направлением"><?php echo office_icon( 'more' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></summary>
				<div class="menu__list">
					<button class="menu__item" type="button" data-dir-rename><?php echo office_icon( 'pencil' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Переименовать</button>
					<button class="menu__item menu__item--gap" type="button" data-dir-archive><?php echo office_icon( 'archive' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Отправить в архив</button>
				</div>
			</details>
			<button class="grip grip--btn" type="button" data-dir-grip aria-label="<?php echo esc_attr( 'Порядок направления «' . $title . '»: Alt + ↑ / ↓' ); ?>" title="Перетащи, чтобы изменить порядок направлений. С клавиатуры: Alt + ↑ / ↓"><?php echo office_icon( 'grip' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
		</div>
		<div class="panel">
			<ul class="tree" data-list data-parent="<?php echo (int) $id; ?>" data-sort-group="tasks">
				<?php
				foreach ( $tasks as $task ) {
					office_tree_row( $task );
				}
				?>
			</ul>
			<form class="add-row" data-add data-parent="<?php echo (int) $id; ?>">
				<?php echo office_icon( 'plus', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
				<input type="text" name="title" maxlength="255" autocomplete="off" placeholder="Новая задача" aria-label="<?php echo esc_attr( 'Новая задача в направлении «' . $title . '»' ); ?>">
				<span class="add-row__hint">Enter</span>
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
