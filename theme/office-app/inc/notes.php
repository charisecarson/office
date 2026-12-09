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
 * Пост в ленте задачи (макет `task.*`): в шапке заголовок (имени автора нет) и дата светлым (дата видна при наведении и фокусе), булавка у закреплённого, метка «Скрыт от клиентов» только у
 * скрытого, меню «…» (Править, Выше / Ниже, Закрепить, Показать / Скрыть клиентам, Удалить), ручка порядка, заголовок, текст. Длинный пост сворачивает
 * скрипт («Показать целиком»), закреплённый — нет.
 *
 * @param array<string,mixed> $note Заметка из Notes::shape().
 */
function office_note_article( array $note ): void {
	$id      = (int) $note['id'];
	$pinned  = ! empty( $note['pinned'] );
	$visible = ! empty( $note['client_visible'] );
	$title   = (string) ( $note['title'] ?? '' );
	printf(
		'<article class="post" id="note-%1$d" tabindex="-1" data-note="%1$d" data-excerpt="%2$s"%3$s%4$s>',
		(int) $id,
		esc_attr( (string) $note['excerpt'] ),
		$pinned ? ' data-pinned' : '',
		$visible ? ' data-client-visible' : ''
	);
	echo '<div class="post__in" data-note-sheet><div class="post__h">';
	printf( '<h3 class="post__t" data-note-title%s>%s</h3>', '' !== $title ? '' : ' hidden', esc_html( $title ) );
	printf( '<time class="post__d" data-note-date datetime="%s">%s</time>', esc_attr( (string) ( $note['created_at'] ?? '' ) ), esc_html( office_when( $note['created_at'] ?? null ) ) );
	printf( '<span class="tr__pin" data-pin-mark role="img" aria-label="Закреплён" title="Закреплён"%s>%s</span>', $pinned ? '' : ' hidden', office_icon( 'pin', 'icon--sm' ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	printf( '<span class="post__fl" data-note-hidden%s>%sСкрыт от клиентов</span>', $visible ? ' hidden' : '', office_icon( 'eye-off', 'icon--sm' ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	printf(
		'<button class="icon-btn post__m" type="button" data-note-menu aria-haspopup="menu" aria-expanded="false" aria-label="%s" title="Действия с постом">%s</button>',
		esc_attr( '' !== $title ? 'Действия с постом «' . $title . '»' : 'Действия с постом' ),
		office_icon( 'more' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	printf(
		'<button class="post__g" type="button" data-note-grip aria-label="%s" title="Перетащи, чтобы изменить порядок. С клавиатуры: Alt + ↑ / ↓">%s</button>',
		esc_attr( '' !== $title ? 'Порядок поста «' . $title . '»: Alt + ↑ / ↓' : 'Порядок поста: Alt + ↑ / ↓' ),
		office_icon( 'grip' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	echo '</div>';
	echo '<div class="post__b"><div class="prose" data-note-body>' . $note['view'] . '</div></div>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- HTML прошёл Sanitizer.
	echo '<button class="post__more" type="button" data-note-more aria-expanded="false" hidden>Показать целиком</button>';
	echo '</div></article>';
}

/**
 * Пункт чек-листа: ручка порядка (кнопка, Alt + ↑ / ↓), отметка, текст, правка, ссылка на задачу проекта (если пункт к ней привязан),
 * снятие привязки, удаление.
 *
 * @param array<string,mixed> $item Пункт.
 */
function office_checklist_item( array $item ): void {
	$id   = (int) $item['id'];
	$task = ! empty( $item['task_id'] ) ? (int) $item['task_id'] : 0;
	$text = (string) $item['text'];
	printf( '<li class="row cl-it%s" data-item="%d" data-task="%d">', $task ? ' cl-it--task' : '', (int) $id, (int) $task );
	printf( '<input class="check" type="checkbox" id="ci-%d"%s>', (int) $id, ! empty( $item['done'] ) ? ' checked' : '' );
	printf( '<label class="row__text" for="ci-%d" data-item-text title="%s">%s</label>', (int) $id, esc_attr( $text ), esc_html( $text ) );
	echo '<span class="cl-it__act">';
	printf(
		'<button class="icon-btn icon-btn--sm" type="button" data-item-edit aria-label="Изменить текст" title="Изменить текст">%s</button>',
		office_icon( 'pencil', 'icon--sm' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	$label = 'Открыть задачу «' . (string) ( $item['task_title'] ?? '' ) . '»';
	printf(
		'<a class="icon-btn icon-btn--sm" href="%s" data-item-task aria-label="%s" title="%s"%s>%s</a>',
		esc_url( (string) ( $item['task_url'] ?? '#' ) ),
		esc_attr( $label ),
		esc_attr( $label ),
		$task ? '' : ' hidden',
		office_icon( 'arrow-up-right', 'icon--sm' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	$unlink = 'Снять привязку к задаче «' . (string) ( $item['task_title'] ?? '' ) . '»';
	printf(
		'<button class="icon-btn icon-btn--sm" type="button" data-item-unlink aria-label="%s" title="%s"%s>%s</button>',
		esc_attr( $unlink ),
		esc_attr( $unlink ),
		$task ? '' : ' hidden',
		office_icon( 'unlink', 'icon--sm' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	printf(
		'<button class="icon-btn icon-btn--sm" type="button" data-item-delete aria-label="Удалить пункт" title="Удалить пункт">%s</button>',
		office_icon( 'trash', 'icon--sm' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	office_item_grip( $text );
	echo '</span></li>';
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
 * Раздел чек-листа проекта: карточка со сворачиваемой шапкой (у привязанного точка статуса задачи и значок ↗, у свободного
 * только название; стрелка справа), меню «⋯» с действиями раздела, полоска прогресса, пункты и строка «Новый пункт».
 * Свободный раздел с названием проекта шапки не имеет. Раздел с номером 0 — заготовка для скрипта.
 *
 * @param array<string,mixed> $section Раздел с пунктами (Checklists::sections()).
 * @param bool                $open    Раскрыт ли раздел.
 * @param string              $suffix  Добавка к названию, если у задачи несколько разделов.
 */
function office_checklist_section( array $section, bool $open = false, string $suffix = '' ): void {
	$id     = (int) $section['id'];
	$task   = $section['task'] ?? null;
	$total  = count( $section['items'] );
	$done   = count( array_filter( $section['items'], static fn( $i ) => $i['done'] ) );
	$status = $task ? (string) $task['status'] : 'none';
	$root   = ! $task && Office\Core\Checklists::PROJECT_TITLE === (string) $section['title'];
	printf(
		'<details class="tnode sect" data-checklist="%1$d" data-task="%2$d"%3$s%4$s>',
		(int) $id,
		$task ? (int) $task['id'] : 0,
		$open || $root ? ' open' : '',
		$root ? ' data-root' : ''
	);
	echo '<summary class="sect__h">';
	printf(
		'<span class="st-dot" data-status="%1$s" data-list-dot role="img" aria-label="%2$s" title="%2$s"%3$s></span>',
		esc_attr( $status ),
		esc_attr( OFFICE_APP_STATUSES[ $status ] ),
		$task ? '' : ' hidden'
	);
	printf(
		'<span class="sect__t"><span class="sect__name" data-list-title>%s</span>%s</span>',
		esc_html( (string) $section['title'] ),
		'' !== $suffix ? '<span class="row__suffix"> · ' . esc_html( $suffix ) . '</span>' : ''
	);
	$label = $task ? 'Открыть задачу «' . (string) $task['title'] . '»' : 'Открыть задачу';
	printf(
		'<a class="sect__lk" href="%s" data-list-open aria-label="%s" title="%s"%s>%s</a>',
		esc_url( $task ? (string) $task['url'] : '#' ),
		esc_attr( $label ),
		esc_attr( $label ),
		$task ? '' : ' hidden',
		office_icon( 'arrow-up-right', 'icon--sm' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	echo '<span class="menu menu--end sect__menu">';
	printf(
		'<button class="icon-btn icon-btn--sm" type="button" data-list-menu aria-haspopup="true" aria-expanded="false" aria-label="Действия с разделом" title="Действия с разделом">%s</button>',
		office_icon( 'more' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	echo '<div class="menu__list" data-list-menu-list hidden>';
	printf(
		'<a class="menu__item" href="%s" data-list-open-menu%s>%sОткрыть задачу</a>',
		esc_url( $task ? (string) $task['url'] : '#' ),
		$task ? '' : ' hidden',
		office_icon( 'arrow-up-right' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	printf( '<button class="menu__item" type="button" data-list-rename%s>%sПереименовать</button>', $task ? ' hidden' : '', office_icon( 'pencil' ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	printf( '<button class="menu__item" type="button" data-list-detach%s>%sОтвязать от задачи</button>', $task ? '' : ' hidden', office_icon( 'unlink' ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	echo '<hr class="menu__sep">';
	printf( '<button class="menu__item menu__item--danger" type="button" data-list-delete>%sУдалить раздел</button>', office_icon( 'trash' ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	echo '</div></span>';
	printf( '<span class="twist sect__tw" aria-hidden="true">%s</span>', office_icon( 'chev-right', 'icon--sm' ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	printf(
		'<span class="sect__bar%1$s" data-list-sub role="progressbar" aria-valuemin="0" aria-valuemax="%2$d" aria-valuenow="%3$d" aria-label="%4$s" title="%4$s"><span class="sect__fill" style="width:%5$s%%"></span><span class="sr" data-list-sub-text>%6$s</span></span>',
		$total && $done === $total ? ' sect__bar--full' : '',
		(int) $total,
		(int) $done,
		esc_attr( 'Сделано: ' . $done . ' из ' . $total ),
		esc_attr( $total ? number_format( $done / $total * 100, 2, '.', '' ) : '0' ),
		esc_html( $done . '/' . $total )
	);
	echo '</summary>';
	echo '<ul data-items>';
	foreach ( $section['items'] as $item ) {
		office_checklist_item( $item );
	}
	echo '</ul>';
	echo '<label class="add-row" data-section-add>' . office_icon( 'plus', 'icon--sm' ) . '<input type="text" maxlength="500" autocomplete="off" placeholder="Новый пункт" aria-label="Новый пункт раздела" data-item-add><span class="add-row__hint">Enter</span></label>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	echo '</details>';
}

/**
 * Единый чек-лист проекта: блок со всеми разделами. На экране задачи раздел этой задачи стоит первым и раскрыт, а если его нет —
 * кнопка «Создать раздел задачи». Остальные разделы раскрыты по памяти браузера (скрипт).
 *
 * @param array<int,array<string,mixed>> $sections Разделы (Checklists::for_node()).
 * @param int                            $task_id  Задача экрана или 0 (проект, канбан, информация).
 * @param bool|null                      $on       Включён ли блок в настройках проекта (DECISIONS № 809); null — настройки нет (экран задачи).
 */
function office_checklist_panel( array $sections, int $task_id = 0, ?bool $on = null ): void {
	$total = 0;
	$done  = 0;
	$count = array();
	foreach ( $sections as $section ) {
		$total += count( $section['items'] );
		$done  += count( array_filter( $section['items'], static fn( $i ) => $i['done'] ) );
		if ( $section['task_id'] ) {
			$count[ $section['task_id'] ] = ( $count[ $section['task_id'] ] ?? 0 ) + 1;
		}
	}
	$has_own = $task_id && isset( $count[ $task_id ] );
	printf(
		'<section class="block block--col" data-checklists data-project-checklist="%s"%s%s aria-labelledby="cl-title">',
		esc_attr( Office\Core\Checklists::PROJECT_TITLE ),
		$task_id ? ' data-pane="check" data-focus-task="' . (int) $task_id . '"' : '',
		null === $on ? '' : ' data-side-block="checklist"' . ( $on ? '' : ' hidden' )
	);
	echo '<div class="block__head">';
	printf( '<h2 class="section-title" id="cl-title">%s</h2>', esc_html( Office\Core\Checklists::PROJECT_TITLE ) );
	printf( '<span class="block__meta" data-list-meta>%s</span>', $total ? esc_html( $done . ' из ' . $total ) : '' );
	echo '<details class="menu menu--end">';
	echo '<summary class="icon-btn icon-btn--sm" aria-label="Действия с чек-листом проекта" title="Действия с чек-листом проекта">' . office_icon( 'more' ) . '</summary>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	echo '<div class="menu__list"><button class="menu__item" type="button" data-list-add>' . office_icon( 'plus' ) . 'Добавить раздел</button></div></details></div>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	printf( '<div class="cl-tools" data-list-tools%s><button class="cl-lnk" type="button" data-list-hide aria-pressed="false">%s<span data-list-hide-text>Скрыть выполненные</span></button></div>', $sections ? '' : ' hidden', office_icon( 'eye-off', 'icon--sm' ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	printf( '<p class="block-empty" data-checklist-empty%s>Разделов пока нет. Раздел можно назвать как угодно или привязать к задаче: тогда он называется как она.</p>', $sections ? ' hidden' : '' );
	echo '<div data-sections>';
	foreach ( $sections as $section ) {
		$tid    = (int) ( $section['task_id'] ?? 0 );
		$suffix = $tid && ( $count[ $tid ] ?? 0 ) > 1 ? (string) ( $section['own_title'] ?? '' ) : '';
		office_checklist_section( $section, $tid && $tid === $task_id, $suffix );
	}
	echo '</div>';
	if ( $task_id ) {
		printf( '<div class="block-empty" data-task-create%s><p>У этой задачи нет раздела в чек-листе проекта.</p><button class="btn btn--raised" type="button" data-section-create>%sСоздать раздел задачи</button></div>', $has_own ? ' hidden' : '', office_icon( 'plus' ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	} else {
		printf( '<label class="add-row" data-root-add%s>%s<input type="text" maxlength="500" autocomplete="off" placeholder="Новый пункт" aria-label="Новый пункт чек-листа проекта" data-item-add><span class="add-row__hint">Enter</span></label>', $sections ? ' hidden' : '', office_icon( 'plus', 'icon--sm' ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	}
	echo '</section>';
}

/**
 * Шаблоны для скрипта чек-листа: новый раздел и новый пункт. Скрипт клонирует их, поэтому разметка та же, что у готовых.
 */
function office_checklist_templates(): void {
	echo '<template data-section-template>';
	office_checklist_section(
		array(
			'id'    => 0,
			'title' => '',
			'task'  => null,
			'items' => array(),
		)
	);
	echo '</template><template data-item-template>';
	office_checklist_item(
		array(
			'id'         => 0,
			'text'       => '',
			'done'       => false,
			'task_id'    => null,
			'task_title' => '',
			'task_url'   => '#',
		)
	);
	echo '</template>';
}

/**
 * Файл во вкладке «Файлы» задачи (mode «task») и проекта (mode «project», шаг К1): одна разметка и одни стили на обе вкладки (шаг К1в).
 * Чекбокс выбора, значок или миниатюра, имя-ссылка, мета (у задачи — «в посте», у проекта — откуда файл: задача со ссылкой, проект или
 * пункт сбора материалов), «Скачать», «Удалить файл». Строка нужна и как шаблон для скрипта.
 *
 * @param array<string,mixed> $file Файл из Files::shape() (у проекта — из Files::for_project(), с ключом source).
 * @param string              $mode Вкладка: task или project.
 */
function office_file_row( array $file, string $mode = 'task' ): void {
	$name = (string) $file['name'];
	$url  = home_url( $file['url'] );
	printf( '<li class="file" data-file="%d" data-note="%d" data-created="%s">', (int) $file['id'], (int) ( $file['note_id'] ?? 0 ), esc_attr( (string) ( $file['created_at'] ?? '' ) ) );
	printf(
		'<label class="file__pick"><input class="check" type="checkbox" data-file-select aria-label="%s"></label>',
		esc_attr( '' !== $name ? 'Выбрать файл «' . $name . '»' : 'Выбрать файл' )
	);
	echo '<span class="file__icon">';
	if ( ! empty( $file['is_image'] ) ) {
		printf( '<img src="%s" alt="" loading="lazy">', esc_url( $url ) );
	} else {
		echo office_icon( preg_match( '~^(application/pdf|text/)~', (string) $file['mime'] ) ? 'file-text' : 'file' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	}
	echo '</span>';
	$when = office_file_size( (int) $file['size'] ) . ', ' . office_when( $file['created_at'] );
	if ( 'project' === $mode ) {
		$source = (array) ( $file['source'] ?? array() );
		if ( 'task' === ( $source['kind'] ?? '' ) ) {
			$meta = sprintf( '<a href="%s" data-file-source>%s</a> · %s', esc_url( (string) $source['url'] ), esc_html( (string) $source['title'] ), esc_html( $when ) );
		} elseif ( 'material' === ( $source['kind'] ?? '' ) ) {
			$meta = esc_html( ( '' !== $source['title'] ? 'Сбор материалов: ' . $source['title'] : 'Сбор материалов' ) . ' · ' . $when );
		} else {
			$meta = sprintf( '<a href="%s" data-file-source>Проект</a> · %s', esc_url( (string) ( $source['url'] ?? '#' ) ), esc_html( $when ) );
		}
	} else {
		$meta = esc_html( $when );
		if ( ! empty( $file['note_id'] ) ) {
			$meta .= sprintf( ', <a href="#note-%d" data-file-post>в посте</a>', (int) $file['note_id'] );
		}
	}
	printf(
		'<span class="file__body"><a class="file__name" href="%s" target="_blank" rel="noopener noreferrer">%s</a><span class="file__meta">%s</span></span>',
		esc_url( $url ),
		esc_html( $name ),
		$meta // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Собрано выше с экранированием.
	);
	printf(
		'<a class="icon-btn" href="%s" download="%s" data-file-download aria-label="%s" title="Скачать">%s</a>',
		esc_url( $url ),
		esc_attr( $name ),
		esc_attr( '' !== $name ? 'Скачать «' . $name . '»' : 'Скачать' ),
		office_icon( 'download' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	printf(
		'<button class="icon-btn" type="button" data-file-delete aria-label="%s" title="Удалить файл">%s</button>',
		esc_attr( '' !== $name ? 'Удалить файл «' . $name . '»' : 'Удалить файл' ),
		office_icon( 'trash' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	echo '</li>';
}

/**
 * Строка «Выбрать все» над списком файлов (общая для вкладок «Файлы» задачи и проекта); скрыта, пока файлов меньше двух.
 *
 * @param int $total Сколько файлов в списке сейчас.
 */
function office_files_selectall( int $total ): void {
	printf(
		'<label class="files__all" data-files-all-row%s><input class="check" type="checkbox" data-files-all><span>Выбрать все</span></label>',
		$total > 1 ? '' : ' hidden'
	);
}

/**
 * Кнопки вкладки «Файлы» в плашке действий (общие для задачи и проекта): «Удалить файлы (N)» (видна, когда отмечен хотя бы один файл)
 * и «Удалить все файлы …» (скрыта, когда файлов нет).
 *
 * @param string $clear_attr  Атрибут кнопки «Удалить все» (data-pfiles-clear у проекта, data-files-clear у задачи).
 * @param string $clear_label Текст кнопки «Удалить все».
 * @param int    $total       Сколько файлов в списке сейчас.
 */
function office_files_buttons( string $clear_attr, string $clear_label, int $total ): void {
	printf(
		'<button class="sbtn sbtn--danger" type="button" data-files-delete-selected hidden>%s<span data-files-delete-label>Удалить файлы</span></button>',
		office_icon( 'trash', 'icon--sm' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	);
	printf(
		'<button class="sbtn sbtn--danger" type="button" %s%s>%s%s</button>',
		esc_attr( $clear_attr ),
		$total ? '' : ' hidden',
		office_icon( 'trash', 'icon--sm' ), // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		esc_html( $clear_label )
	);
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
 * @param array<string,mixed> $task Задача из Checklists::active().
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
 * Заметка проекта в блоке «Заметки проекта» на экране проекта: шапка (шеврон и название, «виден клиенту», карандаш, меню «…»,
 * ручка порядка), тело. Название — заголовок заметки, без него в свёрнутом виде — начало текста. Тот же разбор и ту же
 * сортировку на странице задачи покажет `project-notes.js` (шаг 3б плана правок), поэтому разметка не завязана на экран проекта.
 *
 * @param array<string,mixed> $note Заметка.
 */
function office_snote( array $note ): void {
	$title = (string) ( $note['title'] ?? '' );
	printf( '<article class="snote" id="pnote-%1$d" tabindex="-1" data-note="%1$d"%2$s>', (int) $note['id'], ! empty( $note['client_visible'] ) ? ' data-client-visible' : '' );
	echo '<div class="snote__h">';
	echo '<div class="snote__t" data-snote-head>';
	printf( '<h3 class="snote__title"%s>%s</h3>', '' !== $title ? '' : ' hidden', esc_html( $title ) );
	printf( '<span class="snote__x"%s>%s</span>', '' === $title ? '' : ' hidden', esc_html( (string) ( $note['excerpt'] ?? '' ) ) );
	printf( '<button class="dir__tog" type="button" data-snote-toggle aria-expanded="true" aria-label="Свернуть заметку" title="Свернуть">%s</button>', office_icon( 'chev-down', 'icon--sm' ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	echo '</div>';
	office_client_flag_button( ! empty( $note['client_visible'] ), true );
	printf( '<button class="icon-btn icon-btn--sm" type="button" data-note-edit aria-label="Править" title="Править">%s</button>', office_icon( 'pencil', 'icon--sm' ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	echo '<details class="menu menu--end">';
	printf( '<summary class="icon-btn icon-btn--sm" aria-label="Действия с заметкой" title="Действия с заметкой">%s</summary>', office_icon( 'more' ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	echo '<div class="menu__list">';
	printf( '<button class="menu__item snote__mob-edit" type="button" data-note-edit>%sПравить</button>', office_icon( 'pencil' ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	printf( '<button class="menu__item" type="button" data-snote-move="up">%sВыше</button>', office_icon( 'chev-up' ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	printf( '<button class="menu__item" type="button" data-snote-move="down">%sНиже</button>', office_icon( 'chev-down' ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	printf( '<button class="menu__item menu__item--gap" type="button" data-note-delete>%sУдалить</button>', office_icon( 'trash' ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	echo '</div></details>';
	printf( '<button class="dir__grip" type="button" data-snote-grip aria-label="Порядок заметки: Alt + ↑ / ↓" title="Перетащи, чтобы изменить порядок. С клавиатуры: Alt + ↑ / ↓">%s</button>', office_icon( 'grip' ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	echo '</div>';
	echo '<div class="prose snote__b" data-note-body>' . $note['view'] . '</div></article>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- HTML прошёл Sanitizer.
}

/**
 * Блок «Заметки проекта»: отдельный блок в сетке списка задач, шапка как у направления. Заметки идут в порядке владелицы
 * (`Notes::for_node()`), у каждой шеврон, ручка порядка и меню. Если у проекта есть клиенты, у скрытой заметки кнопка
 * «виден клиенту» на наведении темнеет (`data-has-clients`).
 *
 * На странице задачи (`$side`) тот же блок стоит правой колонкой рядом с постами (шаг 3б): сверху навигатор по заметкам
 * (его собирает `project-notes.js`), без заметок — подсказка и кнопка «Новая заметка».
 *
 * @param int  $project_id Проект.
 * @param bool $side       Вариант для страницы задачи.
 */
function office_project_notes( int $project_id, bool $side = false ): void {
	$notes = Office\Core\Notes::for_node( $project_id );
	?>
	<section class="pn<?php echo $side ? ' pn--side' : ''; ?>" data-project-notes aria-labelledby="pn-title">
		<div class="dir__h">
			<div class="dir__t" data-pn-head>
				<h2 class="dir__n" id="pn-title">Заметки проекта</h2>
				<button class="dir__tog" type="button" data-pn-toggle aria-expanded="true" aria-controls="pn-body" aria-label="Свернуть заметки проекта" title="Свернуть"><?php echo office_icon( 'chev-down', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
			</div>
			<button class="sbtn sbtn--fold" type="button" data-notes-fold aria-expanded="true" aria-controls="pn-body"<?php echo $notes ? '' : ' hidden'; ?>><svg class="icon icon--sm" aria-hidden="true" focusable="false"><use href="#i-chev-up"/></svg><span data-fold-text>Свернуть заметки</span></button>
			<button class="icon-btn icon-btn--sm" type="button" data-snote-full aria-label="Новая заметка в редакторе" title="Новая заметка в редакторе"><?php echo office_icon( 'plus', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
		</div>
		<div class="pn__b" id="pn-body">
			<?php if ( $side ) : ?>
				<nav class="pn__nav" data-pn-nav aria-label="Навигатор по заметкам проекта" hidden></nav>
			<?php endif; ?>
			<div class="pn__l" data-snotes<?php echo Office\Core\Projects::client_count( $project_id ) ? ' data-has-clients' : ''; ?>>
				<?php
				foreach ( $notes as $note ) {
					office_snote( $note );
				}
				?>
			</div>
			<?php if ( $side ) : ?>
				<div class="pn__e" data-snotes-empty<?php echo $notes ? ' hidden' : ''; ?>>
					<p>Заметок проекта пока нет. Они общие для всех задач проекта.</p>
					<button class="sbtn" type="button" data-snote-full><?php echo office_icon( 'plus', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Новая заметка</button>
				</div>
			<?php else : ?>
				<p class="dir__e" data-snotes-empty<?php echo $notes ? ' hidden' : ''; ?>>Заметок пока нет. Добавь первую кнопкой с плюсом.</p>
			<?php endif; ?>
		</div>
	</section>
	<template data-snote-template><?php office_snote( office_blank_note() ); ?></template>
	<?php
}
