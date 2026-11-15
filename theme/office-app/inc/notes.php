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
		'id'             => 0,
		'node_id'        => 0,
		'title'          => null,
		'view'           => '',
		'excerpt'        => '',
		'pinned'         => false,
		'client_visible' => false,
		'created_at'     => null,
		'updated_at'     => null,
	);
}

/**
 * Переключатель «виден клиенту» у заметки.
 *
 * @param bool $on    Включён ли.
 * @param bool $small Кнопка поменьше (заметка проекта).
 */
function office_client_flag_button( bool $on, bool $small = false ): void {
	$label = $on ? 'Виден клиенту. Скрыть' : 'Скрыт от клиента. Показать';
	printf(
		'<button class="icon-btn%s%s" type="button" data-note-client aria-pressed="%s" aria-label="%s" data-tip="%s" title="%s">%s</button>',
		$small ? ' icon-btn--sm' : '',
		$on ? ' is-on' : '',
		$on ? 'true' : 'false',
		esc_attr( $label ),
		esc_attr( $label ),
		esc_attr( $label ),
		office_icon( $on ? 'user' : 'eye-off', $small ? 'icon--sm' : '' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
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
		'<article class="note" id="note-%1$d" data-note="%1$d" data-excerpt="%2$s"%3$s%4$s>',
		(int) $id,
		esc_attr( (string) $note['excerpt'] ),
		$pinned ? ' data-pinned' : '',
		! empty( $note['client_visible'] ) ? ' data-client-visible' : ''
	);
	printf( '<div class="note__sheet"><div class="note__bar"><span class="note__author" data-note-author>%s</span><div class="note__actions">', esc_html( (string) ( $note['author'] ?? '' ) ) );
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
		$pinned ? 'Закреплён. Открепить' : 'Закрепить',
		office_icon( 'pin' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	office_client_flag_button( ! empty( $note['client_visible'] ) );
	echo '</div></div>';
	printf( '<h3 class="note__title"%s>%s</h3>', ! empty( $note['title'] ) ? '' : ' hidden', esc_html( (string) ( $note['title'] ?? '' ) ) );
	echo '<div class="note__body"><div class="prose" data-note-body>' . $note['view'] . '</div></div>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- HTML прошёл Sanitizer.
	echo '<button class="note__more" type="button" data-note-more hidden>Показать полностью</button>';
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
 * Пункт чек-листа. В чек-листе проекта вместо связи с постом ссылка на задачу, а ручка порядка — кнопка (Alt + ↑ / ↓).
 *
 * @param array<string,mixed> $item    Пункт.
 * @param bool                $project Пункт чек-листа проекта.
 */
function office_checklist_item( array $item, bool $project = false ): void {
	$id   = (int) $item['id'];
	$note = ! $project && $item['note_id'] ? (int) $item['note_id'] : 0;
	$task = $project && ! empty( $item['task_id'] ) ? (int) $item['task_id'] : 0;
	printf( '<li class="row" data-item="%d" data-note="%d"%s>', (int) $id, (int) $note, $project ? ' data-task="' . (int) $task . '"' : '' );
	if ( $project ) {
		office_item_grip( (string) $item['text'] );
	} else {
		printf( '<span class="grip" title="Перетащи, чтобы изменить порядок">%s</span>', office_icon( 'grip' ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	}
	printf( '<input class="check" type="checkbox" id="ci-%d"%s>', (int) $id, ! empty( $item['done'] ) ? ' checked' : '' );
	printf( '<label class="row__text" for="ci-%d" data-item-text>%s</label>', (int) $id, esc_html( (string) $item['text'] ) );
	printf(
		'<button class="icon-btn icon-btn--sm row__ghost" type="button" data-item-edit aria-label="Изменить текст" title="Изменить текст">%s</button>',
		office_icon( 'pencil', 'icon--sm' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	if ( $project ) {
		$label = 'Открыть задачу «' . (string) ( $item['task_title'] ?? '' ) . '»';
		printf(
			'<a class="row__link" href="%s" data-item-task aria-label="%s" title="%s"%s>%s</a>',
			esc_url( (string) ( $item['task_url'] ?? '#' ) ),
			esc_attr( $label ),
			esc_attr( $label ),
			$task ? '' : ' hidden',
			office_icon( 'arrow-up-right', 'icon--sm' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		);
		$unlink = 'Снять привязку к задаче «' . (string) ( $item['task_title'] ?? '' ) . '»';
		printf(
			'<button class="icon-btn icon-btn--sm row__ghost" type="button" data-item-unlink aria-label="%s" title="%s"%s>%s</button>',
			esc_attr( $unlink ),
			esc_attr( $unlink ),
			$task ? '' : ' hidden',
			office_icon( 'unlink', 'icon--sm' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		);
	} elseif ( $note ) {
		$label = 'Открыть пост «' . (string) $item['note_title'] . '»';
		printf(
			'<a class="row__link" href="#note-%d" data-item-note aria-label="%s" title="%s">%s</a>',
			(int) $note,
			esc_attr( $label ),
			esc_attr( 'Пост «' . (string) $item['note_title'] . '»' ),
			office_icon( 'note', 'icon--sm' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		);
	} else {
		printf(
			'<button class="icon-btn icon-btn--sm row__ghost" type="button" data-item-link aria-label="Связать с постом" title="Связать с постом">%s</button>',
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
 * Ручка порядка пункта чек-листа в правой колонке: кнопка, чтобы Alt + ↑ / ↓ работали с клавиатуры.
 *
 * @param string $text Текст пункта.
 */
function office_item_grip( string $text ): void {
	printf(
		'<button class="grip grip--btn" type="button" data-item-grip aria-label="%s" title="Перетащи, чтобы изменить порядок. С клавиатуры: Alt + ↑ / ↓">%s</button>',
		esc_attr( '' !== $text ? 'Порядок пункта «' . $text . '»: Alt + ↑ / ↓' : 'Порядок пункта: Alt + ↑ / ↓' ),
		office_icon( 'grip' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
}

/**
 * Чек-лист задачи или проекта в правой колонке. Чек-лист проекта с номером 0 ещё не создан: он появится при первом пункте.
 *
 * @param array<string,mixed> $checklist Чек-лист с пунктами.
 * @param bool                $project   Чек-лист проекта.
 */
function office_checklist_block( array $checklist, bool $project = false ): void {
	$id    = (int) $checklist['id'];
	$total = count( $checklist['items'] );
	$done  = count( array_filter( $checklist['items'], static fn( $i ) => $i['done'] ) );
	printf( '<section class="block block--col" data-block="checklist" data-checklist="%1$d" aria-labelledby="cl-title-%1$d">', (int) $id );
	echo '<div class="block__head">';
	printf( '<h2 class="section-title" id="cl-title-%d" data-list-title>%s</h2>', (int) $id, esc_html( (string) $checklist['title'] ) );
	printf( '<span class="block__meta" data-list-meta>%s</span>', $total ? esc_html( $done . ' из ' . $total ) : '' );
	printf( '<details class="menu menu--end"%s>', $project && 0 === $id ? ' hidden' : '' );
	echo '<summary class="icon-btn icon-btn--sm" aria-label="Действия с чек-листом" title="Переименовать, добавить чек-лист, удалить">' . office_icon( 'more' ) . '</summary>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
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
	foreach ( $checklist['items'] as $item ) {
		office_checklist_item( $item, $project );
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
		$meta .= sprintf( ', <a href="#note-%d">в посте</a>', (int) $file['note_id'] );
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
	$last  = count( $units ) - 1;
	while ( $n >= 1024 && $i < $last ) {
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
	echo '<summary class="row row--task trow">';
	$status = (string) $task['status'];
	printf(
		'<span class="st-dot" data-status="%s" role="img" aria-label="%s" title="%s"></span>',
		esc_attr( $status ),
		esc_attr( OFFICE_APP_STATUSES[ $status ] ),
		esc_attr( OFFICE_APP_STATUSES[ $status ] )
	);
	printf( '<span class="row__title"><span class="row__text"%s>%s</span><span class="twist">%s</span></span>', '' !== $path ? ' title="' . esc_attr( $path ) . '"' : '', esc_html( (string) $task['title'] ), office_icon( 'chev-right', 'icon--sm' ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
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
	echo '</summary>';
	// Пункты каждого чек-листа лежат в своём списке: порядок меняется только внутри чек-листа.
	$many = count( $task['lists'] ) > 1;
	foreach ( $task['lists'] as $list ) {
		if ( $many ) {
			printf( '<p class="tnode__list">%s</p>', esc_html( (string) $list['title'] ) );
		}
		printf( '<ul data-col-items data-checklist="%d">', (int) $list['id'] );
		foreach ( $list['items'] as $item ) {
			printf(
				'<li class="row" data-item="%1$d"><input class="check" type="checkbox" id="col-%1$d"%2$s><label class="row__text" for="col-%1$d">%3$s</label>',
				(int) $item['id'],
				! empty( $item['done'] ) ? ' checked' : '',
				esc_html( (string) $item['text'] )
			);
			office_item_grip( (string) $item['text'] );
			echo '</li>';
		}
		echo '</ul>';
	}
	echo '</details></li>';
}

/**
 * Заметка проекта в правой колонке.
 *
 * @param array<string,mixed> $note Заметка.
 */
function office_snote( array $note ): void {
	printf( '<article class="snote" data-note="%d"%s>', (int) $note['id'], ! empty( $note['client_visible'] ) ? ' data-client-visible' : '' );
	echo '<div class="snote__actions">';
	office_client_flag_button( ! empty( $note['client_visible'] ), true );
	printf( '<button class="icon-btn icon-btn--sm" type="button" data-note-edit aria-label="Править" title="Править">%s</button>', office_icon( 'pencil', 'icon--sm' ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	printf( '<button class="icon-btn icon-btn--sm" type="button" data-note-delete aria-label="Удалить" title="Удалить">%s</button>', office_icon( 'trash', 'icon--sm' ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	echo '</div>';
	printf( '<h3 class="snote__title"%s>%s</h3>', ! empty( $note['title'] ) ? '' : ' hidden', esc_html( (string) ( $note['title'] ?? '' ) ) );
	echo '<div class="prose" data-note-body>' . $note['view'] . '</div></article>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- HTML прошёл Sanitizer.
}
