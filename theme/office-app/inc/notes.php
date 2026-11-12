<?php
/**
 * Вывод заметок, закрепов, чек-листов и файлов. Те же функции строят <template>, которые клонируют скрипты.
 *
 * @package Office\App
 */

defined( 'ABSPATH' ) || exit;

/**
 * Пустая заметка для шаблона скрипта.
 *
 * @return array<string,mixed>
 */
function office_blank_note(): array {
	return array(
		'id'         => 0,
		'node_id'    => 0,
		'title'      => null,
		'view'       => '',
		'excerpt'    => '',
		'pinned'     => false,
		'created_at' => null,
		'updated_at' => null,
	);
}

/**
 * Заметка в ленте задачи.
 *
 * @param array<string,mixed> $note Заметка из Notes::shape().
 */
function office_note_article( array $note ): void {
	$id     = (int) $note['id'];
	$pinned = ! empty( $note['pinned'] );
	printf(
		'<article class="note" id="note-%1$d" data-note="%1$d" data-excerpt="%2$s"%3$s>',
		(int) $id,
		esc_attr( (string) $note['excerpt'] ),
		$pinned ? ' data-pinned' : ''
	);
	echo '<div class="note__sheet"><div class="note__actions">';
	printf(
		'<button class="icon-btn" type="button" data-note-edit aria-label="Править" data-tip="Править">%s</button>',
		office_icon( 'pencil' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	printf(
		'<button class="icon-btn" type="button" data-note-delete aria-label="Удалить" data-tip="Удалить">%s</button>',
		office_icon( 'trash' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	printf(
		'<button class="icon-btn%s" type="button" data-note-pin aria-pressed="%s" aria-label="%s" data-tip="%s">%s</button>',
		$pinned ? ' is-on' : '',
		$pinned ? 'true' : 'false',
		$pinned ? 'Открепить' : 'Закрепить',
		$pinned ? 'Закреплена. Открепить' : 'Закрепить',
		office_icon( 'pin' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	echo '</div>';
	printf( '<h3 class="note__title"%s>%s</h3>', ! empty( $note['title'] ) ? '' : ' hidden', esc_html( (string) ( $note['title'] ?? '' ) ) );
	echo '<div class="prose" data-note-body>' . $note['view'] . '</div>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- HTML прошёл Sanitizer.
	echo '</div></article>';
}

/**
 * Закреп в шапке задачи.
 *
 * @param array<string,mixed> $note Заметка.
 */
function office_pin_item( array $note ): void {
	$id    = (int) $note['id'];
	$title = (string) ( $note['title'] ?? '' );
	printf( '<details class="pin" data-pin="%d"><summary>', (int) $id );
	echo office_icon( 'pin', 'icon--sm pin-mark' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	printf( '<span class="pin__title">%s</span>', esc_html( '' !== $title ? $title : (string) $note['excerpt'] ) );
	if ( '' !== $title ) {
		printf( '<span class="pin__excerpt">%s</span>', esc_html( (string) $note['excerpt'] ) );
	}
	echo office_icon( 'chev-right', 'icon--sm icon--chev' ) . '</summary>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	echo '<div class="pin__body prose">' . $note['view']; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- HTML прошёл Sanitizer.
	printf( '<p class="pin__foot"><a class="text-link" href="#note-%d">Показать в ленте</a></p></div></details>', (int) $id );
}

/**
 * Пункт чек-листа.
 *
 * @param array<string,mixed> $item Пункт.
 */
function office_checklist_item( array $item ): void {
	$id   = (int) $item['id'];
	$note = $item['note_id'] ? (int) $item['note_id'] : 0;
	printf( '<li class="row" data-item="%d" data-note="%d">', (int) $id, (int) $note );
	printf( '<span class="grip" title="Перетащи, чтобы изменить порядок">%s</span>', office_icon( 'grip' ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	printf( '<input class="check" type="checkbox" id="ci-%d"%s>', (int) $id, ! empty( $item['done'] ) ? ' checked' : '' );
	printf( '<label class="row__text" for="ci-%d" data-item-text>%s</label>', (int) $id, esc_html( (string) $item['text'] ) );
	printf(
		'<button class="icon-btn icon-btn--sm row__ghost" type="button" data-item-edit aria-label="Изменить текст" title="Изменить текст">%s</button>',
		office_icon( 'pencil', 'icon--sm' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	if ( $note ) {
		$label = 'Открыть заметку «' . (string) $item['note_title'] . '»';
		printf(
			'<a class="row__link" href="#note-%d" data-item-note aria-label="%s" title="%s">%s</a>',
			(int) $note,
			esc_attr( $label ),
			esc_attr( 'Заметка «' . (string) $item['note_title'] . '»' ),
			office_icon( 'note', 'icon--sm' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		);
	} else {
		printf(
			'<button class="icon-btn icon-btn--sm row__ghost" type="button" data-item-link aria-label="Связать с заметкой" title="Связать с заметкой">%s</button>',
			office_icon( 'note', 'icon--sm' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		);
	}
	printf(
		'<button class="icon-btn icon-btn--sm row__ghost" type="button" data-item-delete aria-label="Удалить пункт" title="Удалить пункт">%s</button>',
		office_icon( 'trash', 'icon--sm' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	echo '</li>';
}

/**
 * Чек-лист задачи в правой колонке.
 *
 * @param array<string,mixed> $list Чек-лист с пунктами.
 */
function office_checklist_block( array $list ): void {
	$id    = (int) $list['id'];
	$total = count( $list['items'] );
	$done  = count( array_filter( $list['items'], static fn( $i ) => $i['done'] ) );
	printf( '<section class="block" data-block="checklist" data-checklist="%1$d" aria-labelledby="cl-title-%1$d">', (int) $id );
	echo '<div class="block__head">';
	printf( '<h2 class="section-title" id="cl-title-%d" data-list-title>%s</h2>', (int) $id, esc_html( (string) $list['title'] ) );
	printf( '<span class="block__meta" data-list-meta>%s</span>', $total ? esc_html( $done . ' из ' . $total ) : '' );
	echo '<details class="menu menu--end"><summary class="icon-btn icon-btn--sm" aria-label="Действия с чек-листом" title="Переименовать, добавить чек-лист, удалить">' . office_icon( 'more' ) . '</summary>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	echo '<div class="menu__list">';
	echo '<button class="menu__item" type="button" data-list-rename>Переименовать</button>';
	echo '<button class="menu__item" type="button" data-list-add>Добавить чек-лист</button>';
	echo '<button class="menu__item menu__item--gap" type="button" data-list-delete>Удалить чек-лист</button>';
	echo '</div></details></div>';
	printf(
		'<div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="%d" aria-valuenow="%d" aria-label="Выполнено пунктов"><span class="progress__bar" style="width:%s%%"></span></div>',
		(int) $total,
		(int) $done,
		esc_attr( $total ? number_format( $done / $total * 100, 2, '.', '' ) : '0' )
	);
	echo '<ul data-items>';
	foreach ( $list['items'] as $item ) {
		office_checklist_item( $item );
	}
	echo '</ul>';
	echo '<label class="add-row">' . office_icon( 'plus', 'icon--sm' ) . '<input type="text" maxlength="500" autocomplete="off" placeholder="Новый пункт" aria-label="Новый пункт чек-листа" data-item-add><span class="add-row__hint">Enter</span></label>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	echo '</section>';
}

/**
 * Файл задачи.
 *
 * @param array<string,mixed> $file Файл из Files::shape().
 */
function office_file_row( array $file ): void {
	printf( '<li class="row file" data-file="%d" data-note="%d">', (int) $file['id'], (int) ( $file['note_id'] ?? 0 ) );
	echo '<span class="file__icon">';
	if ( ! empty( $file['is_image'] ) ) {
		printf( '<img src="%s" alt="" loading="lazy">', esc_url( home_url( $file['url'] ) ) );
	} else {
		echo office_icon( preg_match( '~^(application/pdf|text/)~', (string) $file['mime'] ) ? 'file-text' : 'file' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	}
	echo '</span>';
	$when = office_when( $file['created_at'] );
	$meta = esc_html( office_file_size( (int) $file['size'] ) . ', ' . $when );
	if ( ! empty( $file['note_id'] ) ) {
		$meta .= sprintf( ', <a href="#note-%d">в заметке</a>', (int) $file['note_id'] );
	}
	printf(
		'<span class="file__body"><a class="file__name" href="%s" target="_blank" rel="noopener noreferrer">%s</a><span class="file__meta">%s</span></span>',
		esc_url( home_url( $file['url'] ) ),
		esc_html( (string) $file['name'] ),
		$meta // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Собрано выше с экранированием.
	);
	printf(
		'<a class="icon-btn icon-btn--sm row__ghost" href="%s" download="%s" aria-label="Скачать" title="Скачать">%s</a>',
		esc_url( home_url( $file['url'] ) ),
		esc_attr( (string) $file['name'] ),
		office_icon( 'download', 'icon--sm' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	printf(
		'<button class="icon-btn icon-btn--sm row__ghost" type="button" data-file-delete aria-label="Удалить файл" title="Удалить файл">%s</button>',
		office_icon( 'trash', 'icon--sm' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	echo '</li>';
}

/**
 * Размер файла по-русски: 4,8 МБ.
 *
 * @param int $bytes Байты.
 */
function office_file_size( int $bytes ): string {
	$units = array( 'Б', 'КБ', 'МБ', 'ГБ' );
	$n     = (float) $bytes;
	$i     = 0;
	while ( $n >= 1024 && $i < count( $units ) - 1 ) {
		$n /= 1024;
		++$i;
	}
	$text = 0 === $i || $n >= 10 ? (string) round( $n ) : str_replace( '.', ',', number_format( $n, 1, '.', '' ) );
	return $text . ' ' . $units[ $i ];
}

/**
 * Задача с пунктами чек-листов в правой колонке главной и проекта.
 *
 * @param array<string,mixed> $task Задача из Checklists::active() и open_in_project().
 */
function office_column_task( array $task ): void {
	$done  = (int) $task['done'];
	$total = (int) $task['total'];
	$path  = implode( ' / ', $task['path'] );
	printf( '<li data-task="%d"><details class="tnode"%s>', (int) $task['id'], '' );
	echo '<summary class="row row--task trow"><span class="twist">' . office_icon( 'chev-right', 'icon--sm' ) . '</span>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	$status = (string) $task['status'];
	printf(
		'<span class="st-dot" data-status="%s" role="img" aria-label="%s" title="%s"></span>',
		esc_attr( $status ),
		esc_attr( OFFICE_APP_STATUSES[ $status ] ),
		esc_attr( OFFICE_APP_STATUSES[ $status ] )
	);
	printf( '<span class="row__text"%s>%s</span>', '' !== $path ? ' title="' . esc_attr( $path ) . '"' : '', esc_html( (string) $task['title'] ) );
	printf(
		'<span class="row__sub row__sub--check" data-task-sub title="%s"><span class="progress progress--mini"><span class="progress__bar" style="width:%s%%"></span></span><span data-task-sub-text>%s</span></span>',
		esc_attr( 'Чек-лист: ' . $done . ' из ' . $total ),
		esc_attr( $total ? number_format( $done / $total * 100, 2, '.', '' ) : '0' ),
		esc_html( $done . '/' . $total )
	);
	printf(
		'<a class="row__link" href="%s" aria-label="%s" title="Открыть задачу">%s</a>',
		esc_url( $task['url'] ),
		esc_attr( 'Открыть задачу «' . $task['title'] . '»' ),
		office_icon( 'arrow-up-right', 'icon--sm' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	echo '</summary><ul>';
	$many = count( $task['lists'] ) > 1;
	foreach ( $task['lists'] as $list ) {
		if ( $many ) {
			printf( '<li class="tnode__list">%s</li>', esc_html( (string) $list['title'] ) );
		}
		foreach ( $list['items'] as $item ) {
			printf(
				'<li class="row" data-item="%1$d"><input class="check" type="checkbox" id="col-%1$d"%2$s><label class="row__text" for="col-%1$d">%3$s</label></li>',
				(int) $item['id'],
				! empty( $item['done'] ) ? ' checked' : '',
				esc_html( (string) $item['text'] )
			);
		}
	}
	echo '</ul></details></li>';
}

/**
 * Заметка проекта в правой колонке.
 *
 * @param array<string,mixed> $note Заметка.
 */
function office_snote( array $note ): void {
	printf( '<article class="snote" data-note="%d">', (int) $note['id'] );
	echo '<div class="snote__actions">';
	printf( '<button class="icon-btn icon-btn--sm" type="button" data-note-edit aria-label="Править" title="Править">%s</button>', office_icon( 'pencil', 'icon--sm' ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	printf( '<button class="icon-btn icon-btn--sm" type="button" data-note-delete aria-label="Удалить" title="Удалить">%s</button>', office_icon( 'trash', 'icon--sm' ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	echo '</div>';
	printf( '<h3 class="snote__title"%s>%s</h3>', ! empty( $note['title'] ) ? '' : ' hidden', esc_html( (string) ( $note['title'] ?? '' ) ) );
	echo '<div class="prose" data-note-body>' . $note['view'] . '</div></article>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- HTML прошёл Sanitizer.
}
