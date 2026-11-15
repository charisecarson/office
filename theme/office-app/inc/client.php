<?php
/**
 * Клиентский режим чтения: экраны, строки дерева, заметки и чек-листы без элементов правки.
 * Клиенту отдаются только готовые данные: проекты из project_members и заметки с признаком «виден клиенту».
 *
 * @package Office\App
 */

defined( 'ABSPATH' ) || exit;

/**
 * Экран для клиента. Остальные экраны закрыты: управляющие — «Нет доступа», неизвестные — 404.
 *
 * @param string $name Имя экрана из маршрута.
 * @param int    $id   Узел из маршрута.
 * @return array<string,mixed>
 */
function office_app_client_screen( string $name, int $id ): array {
	if ( ! current_user_can( 'office_read' ) ) {
		return office_app_make_screen( 'forbidden', 'Нет доступа', 403 );
	}

	switch ( $name ) {
		case 'home':
			return office_app_make_screen( 'client-home', 'Проекты', 200, 'home', array( 'projects' => Office\Core\Projects::visible( get_current_user_id() ) ) );

		case 'project':
			return office_app_client_project_screen( $id );

		case 'task':
			return office_app_client_task_screen( $id );

		case 'search':
			return office_app_search_screen();

		case 'settings':
		case 'archive':
		case 'reference':
		case 'project-board':
		case 'project-wall':
		case 'task-prompts':
		case 'plan':
			return office_app_make_screen( 'forbidden', 'Нет доступа', 403 );

		default:
			return office_app_make_screen( '404', 'Страница не найдена', 404 );
	}
}

/**
 * Экран проекта для клиента. Чужой и архивный проект — 404, как будто его нет.
 *
 * @param int $id Проект.
 * @return array<string,mixed>
 */
function office_app_client_project_screen( int $id ): array {
	$project = Office\Core\Projects::get( $id );
	if ( ! $project || $project['archived'] || ! office_can_read_project( get_current_user_id(), $id ) ) {
		return office_app_make_screen( '404', 'Страница не найдена', 404 );
	}
	unset( $project['directions'] );
	return office_app_make_screen(
		'client-project',
		$project['title'],
		200,
		'projects',
		array(
			'project'    => $project,
			'directions' => Office\Core\Nodes::tree( $id ),
			'notes'      => Office\Core\Notes::visible_to( Office\Core\Notes::for_node( $id ), get_current_user_id() ),
		)
	);
}

/**
 * Экран задачи для клиента. Проект и направление уводят на экран проекта; архивное, скрытое от клиентов и чужое — 404.
 *
 * @param int $id Узел.
 * @return array<string,mixed>
 */
function office_app_client_task_screen( int $id ): array {
	$row = Office\Core\Nodes::row( $id );
	if ( ! $row || ! office_can_read_project( get_current_user_id(), $row['project_id'] ) ) {
		return office_app_make_screen( '404', 'Страница не найдена', 404 );
	}
	$map = Office\Core\Nodes::project_rows( $row['project_id'] );
	if ( ! office_can_read_node( get_current_user_id(), $row, $map ) ) {
		return office_app_make_screen( '404', 'Страница не найдена', 404 );
	}
	if ( $row['depth'] < 2 ) {
		wp_safe_redirect( Office\Core\Nodes::url( $row ) );
		exit;
	}

	$user = get_current_user_id();
	return office_app_make_screen(
		'client-task',
		$row['title'],
		200,
		'projects',
		array(
			'project'    => Office\Core\Projects::get( $row['project_id'] ),
			'task'       => Office\Core\Nodes::shape( $row ),
			'path'       => array_map( array( Office\Core\Nodes::class, 'shape' ), Office\Core\Nodes::ancestors( $id, $map ) ),
			'children'   => Office\Core\Nodes::branch( $id ),
			'notes'      => Office\Core\Notes::visible_to( Office\Core\Notes::for_node( $id ), $user ),
			'checklists' => Office\Core\Checklists::for_reader( $id, $user ),
		)
	);
}

/**
 * Строка задачи в режиме чтения: статус, название-ссылка, счётчики; подзадачи вложены. Метки клиенту не показываются.
 *
 * @param array<string,mixed> $node Узел из Nodes::tree() или Nodes::branch().
 */
function office_client_row( array $node ): void {
	$status = (string) $node['status'];
	$label  = OFFICE_APP_STATUSES[ $status ] ?? OFFICE_APP_STATUSES['none'];
	$check  = $node['checklist'];

	echo '<li data-status="' . esc_attr( $status ) . '">';
	printf( '<div class="row row--task crow%s"%s>', office_talk_is_new( $node ) ? ' is-new' : '', 'done' === $status ? ' data-done' : '' );
	printf( '<span class="st-dot" data-status="%s" role="img" aria-label="%s" title="%s"></span>', esc_attr( $status ), esc_attr( 'Статус: ' . $label ), esc_attr( $label ) );
	printf( '<a class="row__text" href="%s">%s</a>', esc_url( $node['url'] ), esc_html( $node['title'] ) );
	if ( $check['total'] > 0 ) {
		printf( '<span class="row__sub" title="%s">%d/%d</span>', esc_attr( sprintf( 'Чек-лист: %d из %d', $check['done'], $check['total'] ) ), (int) $check['done'], (int) $check['total'] );
	}
	$notes = (int) ( $node['notes'] ?? 0 );
	if ( $notes > 0 ) {
		printf(
			'<span class="row__sub row__sub--notes" title="%s">%s%d</span>',
			esc_attr( 'Постов: ' . $notes ),
			office_icon( 'note', 'icon--sm' ), // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
			(int) $notes
		);
	}
	echo office_talk_pill( $node ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	echo '</div>';
	if ( ! empty( $node['children'] ) ) {
		echo '<ul class="crow-sub">';
		foreach ( $node['children'] as $child ) {
			office_client_row( $child );
		}
		echo '</ul>';
	}
	echo '</li>';
}

/**
 * Заметка в режиме чтения.
 *
 * @param array<string,mixed> $note Заметка из Notes::shape().
 */
function office_client_note( array $note ): void {
	printf( '<article class="note" id="note-%d">', (int) $note['id'] );
	echo '<div class="note__sheet">';
	if ( ! empty( $note['title'] ) ) {
		printf( '<h3 class="note__title">%s</h3>', esc_html( (string) $note['title'] ) );
	}
	echo '<div class="prose">' . $note['view'] . '</div>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- HTML прошёл Sanitizer.
	printf( '<p class="note__meta">%s</p>', esc_html( 'Изменена ' . office_when( $note['updated_at'] ) ) );
	echo '</div></article>';
}

/**
 * Чек-лист в режиме чтения: пункты без правки, ссылка на заметку — только если заметка видна клиенту.
 *
 * @param array<string,mixed> $checklist Чек-лист с пунктами.
 */
function office_client_checklist( array $checklist ): void {
	$id    = (int) $checklist['id'];
	$total = count( $checklist['items'] );
	$done  = count( array_filter( $checklist['items'], static fn( $i ) => $i['done'] ) );
	printf( '<section class="block" aria-labelledby="cl-title-%1$d">', (int) $id );
	echo '<div class="block__head">';
	printf( '<h2 class="section-title" id="cl-title-%d">%s</h2>', (int) $id, esc_html( (string) $checklist['title'] ) );
	printf( '<span class="block__meta">%s</span>', $total ? esc_html( $done . ' из ' . $total ) : '' );
	echo '</div>';
	printf(
		'<div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="%d" aria-valuenow="%d" aria-label="Выполнено пунктов"><span class="progress__bar" style="width:%s%%"></span></div>',
		(int) $total,
		(int) $done,
		esc_attr( $total ? number_format( $done / $total * 100, 2, '.', '' ) : '0' )
	);
	echo '<ul>';
	foreach ( $checklist['items'] as $item ) {
		echo '<li class="row">';
		printf( '<input class="check" type="checkbox" disabled aria-label="%s"%s>', esc_attr( (string) $item['text'] ), ! empty( $item['done'] ) ? ' checked' : '' );
		printf( '<span class="row__text"%s>%s</span>', ! empty( $item['done'] ) ? ' data-done' : '', esc_html( (string) $item['text'] ) );
		if ( $item['note_id'] ) {
			printf(
				'<a class="row__link" href="#note-%d" aria-label="%s" title="%s">%s</a>',
				(int) $item['note_id'],
				esc_attr( 'Открыть пост «' . (string) $item['note_title'] . '»' ),
				esc_attr( 'Пост «' . (string) $item['note_title'] . '»' ),
				office_icon( 'note', 'icon--sm' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
			);
		}
		echo '</li>';
	}
	echo '</ul></section>';
}
