<?php
/**
 * Маршруты приложения и выбор экрана.
 *
 * @package Office\App
 */

defined( 'ABSPATH' ) || exit;

const OFFICE_APP_ROUTES_VERSION = '3';

/**
 * Правила адресов. Записи и страницы WordPress не используются.
 *
 * @return array<string,string>
 */
function office_app_rules(): array {
	return array(
		'^project/([0-9]+)/(board|wall)/?$'            => 'index.php?office_screen=project-$matches[2]&office_id=$matches[1]',
		'^project/([0-9]+)/?$'                         => 'index.php?office_screen=project&office_id=$matches[1]',
		'^task/([0-9]+)/prompts/?$'                    => 'index.php?office_screen=task-prompts&office_id=$matches[1]',
		'^task/([0-9]+)/?$'                            => 'index.php?office_screen=task&office_id=$matches[1]',
		'^(archive|reference|search|settings|plan)/?$' => 'index.php?office_screen=$matches[1]',
	);
}

add_action(
	'init',
	static function (): void {
		foreach ( office_app_rules() as $regex => $query ) {
			add_rewrite_rule( $regex, $query, 'top' );
		}
		if ( get_option( 'office_app_routes' ) !== OFFICE_APP_ROUTES_VERSION ) {
			flush_rewrite_rules( false );
			update_option( 'office_app_routes', OFFICE_APP_ROUTES_VERSION, true );
		}
	}
);

add_action(
	'after_switch_theme',
	static function (): void {
		delete_option( 'office_app_routes' );
	}
);

add_filter(
	'query_vars',
	static function ( array $vars ): array {
		$vars[] = 'office_screen';
		$vars[] = 'office_id';
		return $vars;
	}
);

// Главный запрос записей не нужен: экраны берут данные из плагина.
add_filter(
	'posts_pre_query',
	static function ( $posts, WP_Query $query ) {
		return $query->is_main_query() && ! is_admin() ? array() : $posts;
	},
	10,
	2
);

// Тема без плагина не открывается: защита от гостей живёт в плагине.
add_action(
	'template_redirect',
	static function (): void {
		if ( function_exists( 'office_can_manage' ) ) {
			return;
		}
		if ( ! is_user_logged_in() ) {
			wp_safe_redirect( wp_login_url() );
			exit;
		}
		wp_die( 'Плагин office-core не активен.', 'Онлайн-офис', array( 'response' => 503 ) );
	},
	1
);

add_filter(
	'template_include',
	static function (): string {
		return OFFICE_APP_DIR . '/index.php';
	},
	99
);

add_filter(
	'document_title_parts',
	static function (): array {
		return array(
			'title' => office_app_screen()['title'],
			'site'  => get_bloginfo( 'name' ),
		);
	}
);

add_filter(
	'document_title_separator',
	static fn() => '·'
);

/**
 * Текущий экран: шаблон, заголовок, статус ответа и данные.
 *
 * @return array<string,mixed>
 */
function office_app_screen(): array {
	static $screen = null;
	if ( null !== $screen ) {
		return $screen;
	}

	global $wp;
	$name = (string) get_query_var( 'office_screen' );
	$id   = absint( get_query_var( 'office_id' ) );

	if ( '' === $name ) {
		$name = '' === trim( (string) $wp->request, '/' ) && ! is_404() ? 'home' : '404';
	}

	if ( ! office_can_manage() ) {
		$screen = office_app_client_screen( $name, $id );
		return $screen;
	}

	switch ( $name ) {
		case 'home':
			$screen = office_app_make_screen( 'home', 'Проекты', 200, 'home' );
			break;

		case 'settings':
			$screen = office_app_make_screen( 'settings', 'Настройки', 200, 'settings' );
			break;

		case 'archive':
			$screen = office_app_make_screen( 'archive', 'Архив', 200, 'archive', array( 'items' => Office\Core\Nodes::archived( get_current_user_id() ) ) );
			break;

		case 'project':
			$screen = office_app_project_screen( $id );
			break;

		case 'project-board':
			$screen = office_app_board_screen( $id );
			break;

		case 'project-wall':
			$screen = office_app_wall_screen( $id );
			break;

		case 'reference':
			$screen = office_app_make_screen(
				'wall',
				'Справочник',
				200,
				'reference',
				array(
					'scope' => 'reference',
					'wall'  => Office\Core\Wall::get( null ),
				)
			);
			break;

		case 'task':
			$screen = office_app_task_screen( $id );
			break;

		case 'task-prompts':
			$screen = office_app_prompts_screen( $id );
			break;

		case 'search':
			$screen = office_app_search_screen();
			break;

		case 'plan':
			$screen = office_app_make_screen( 'plan', 'План', 200, 'plan', array( 'items' => Office\Core\Plan::for_user( get_current_user_id() ) ) );
			break;

		default:
			$screen = office_app_make_screen( '404', 'Страница не найдена', 404 );
	}

	return $screen;
}

/**
 * Экран проекта. Архивный проект — экран «в архиве».
 *
 * @param int $id Проект.
 * @return array<string,mixed>
 */
function office_app_project_screen( int $id ): array {
	$project = Office\Core\Projects::get( $id );
	if ( ! $project || ! office_can_read_project( get_current_user_id(), $id ) ) {
		return office_app_make_screen( '404', 'Страница не найдена', 404 );
	}
	if ( $project['archived'] ) {
		return office_app_make_screen( 'gone', $project['title'], 404, 'projects', array( 'kind' => 'Проект' ) );
	}
	unset( $project['directions'] );
	return office_app_make_screen(
		'project',
		$project['title'],
		200,
		'projects',
		array(
			'project'    => $project,
			'directions' => Office\Core\Nodes::tree( $id ),
		)
	);
}

/**
 * Канбан проекта. Архивный проект — экран «в архиве».
 *
 * @param int $id Проект.
 * @return array<string,mixed>
 */
function office_app_board_screen( int $id ): array {
	$project = Office\Core\Projects::get( $id );
	if ( ! $project || ! office_can_read_project( get_current_user_id(), $id ) ) {
		return office_app_make_screen( '404', 'Страница не найдена', 404 );
	}
	if ( $project['archived'] ) {
		return office_app_make_screen( 'gone', $project['title'], 404, 'projects', array( 'kind' => 'Проект' ) );
	}
	unset( $project['directions'] );
	return office_app_make_screen(
		'board',
		'Канбан: ' . $project['title'],
		200,
		'projects',
		array(
			'project' => $project,
			'board'   => Office\Core\Board::get( $id ),
		)
	);
}

/**
 * Сводная проекта. Архивный проект — экран «в архиве».
 *
 * @param int $id Проект.
 * @return array<string,mixed>
 */
function office_app_wall_screen( int $id ): array {
	$project = Office\Core\Projects::get( $id );
	if ( ! $project || ! office_can_read_project( get_current_user_id(), $id ) ) {
		return office_app_make_screen( '404', 'Страница не найдена', 404 );
	}
	if ( $project['archived'] ) {
		return office_app_make_screen( 'gone', $project['title'], 404, 'projects', array( 'kind' => 'Проект' ) );
	}
	$project['dirs'] = count( $project['directions'] );
	unset( $project['directions'] );
	return office_app_make_screen(
		'wall',
		'Информация: ' . $project['title'],
		200,
		'projects',
		array(
			'scope'   => 'wall',
			'project' => $project,
			'wall'    => Office\Core\Wall::get( $id ),
		)
	);
}

/**
 * Экран задачи. Проект и направление уводят на экран проекта, архивное — экран «в архиве».
 *
 * @param int $id Узел.
 * @return array<string,mixed>
 */
function office_app_task_screen( int $id ): array {
	$row = Office\Core\Nodes::row( $id );
	if ( ! $row || ! office_can_read_project( get_current_user_id(), $row['project_id'] ) ) {
		return office_app_make_screen( '404', 'Страница не найдена', 404 );
	}
	if ( $row['depth'] < 2 ) {
		wp_safe_redirect( Office\Core\Nodes::url( $row ) );
		exit;
	}

	$map       = Office\Core\Nodes::project_rows( $row['project_id'] );
	$ancestors = Office\Core\Nodes::ancestors( $id, $map );
	if ( Office\Core\Nodes::is_hidden( $row, $map ) ) {
		return office_app_make_screen( 'gone', $row['title'], 404, 'projects', array( 'kind' => 'Задача' ) );
	}

	return office_app_make_screen(
		'task',
		$row['title'],
		200,
		'projects',
		array(
			'project'    => Office\Core\Projects::get( $row['project_id'] ),
			'task'       => Office\Core\Nodes::shape( $row, Office\Core\Nodes::is_client_closed( $row, $map ) ),
			'path'       => array_map( array( Office\Core\Nodes::class, 'shape' ), $ancestors ),
			'children'   => Office\Core\Nodes::branch( $id ),
			'siblings'   => array_reduce(
				$ancestors,
				static fn( $carry, $a ) => 1 === $a['depth'] ? Office\Core\Nodes::active_children( $a['id'], $map ) : $carry,
				array()
			),
			'notes'      => Office\Core\Notes::for_node( $id ),
			'checklists' => Office\Core\Checklists::for_node( $id ),
			'files'      => Office\Core\Files::for_node( $id ),
			'plan'       => Office\Core\Blocks::for_node( get_current_user_id(), $id ),
		)
	);
}

/**
 * Доска промтов задачи. Задача без доски уводит на экран задачи, архивное — экран «в архиве».
 *
 * @param int $id Узел.
 * @return array<string,mixed>
 */
function office_app_prompts_screen( int $id ): array {
	$row = Office\Core\Nodes::row( $id );
	if ( ! $row || ! office_can_read_project( get_current_user_id(), $row['project_id'] ) ) {
		return office_app_make_screen( '404', 'Страница не найдена', 404 );
	}
	if ( $row['depth'] < 2 || ! $row['has_board'] ) {
		wp_safe_redirect( Office\Core\Nodes::url( $row ) );
		exit;
	}

	$map       = Office\Core\Nodes::project_rows( $row['project_id'] );
	$ancestors = Office\Core\Nodes::ancestors( $id, $map );
	if ( Office\Core\Nodes::is_hidden( $row, $map ) ) {
		return office_app_make_screen( 'gone', $row['title'], 404, 'projects', array( 'kind' => 'Задача' ) );
	}

	return office_app_make_screen(
		'prompts',
		'Доска промтов: ' . $row['title'],
		200,
		'projects',
		array(
			'project' => Office\Core\Projects::get( $row['project_id'] ),
			'task'    => Office\Core\Nodes::shape( $row ),
			'path'    => array_map( array( Office\Core\Nodes::class, 'shape' ), $ancestors ),
			'items'   => Office\Core\Prompts::for_node( $id ),
		)
	);
}

/**
 * Описание экрана.
 *
 * @param string              $view   Шаблон screen-{view}.php.
 * @param string              $title  Заголовок окна.
 * @param int                 $status Код ответа.
 * @param string              $rail   Активный пункт колонки значков.
 * @param array<string,mixed> $data   Данные шаблона.
 * @return array<string,mixed>
 */
function office_app_make_screen( string $view, string $title, int $status, string $rail = '', array $data = array() ): array {
	return array(
		'view'   => $view,
		'title'  => $title,
		'status' => $status,
		'rail'   => $rail,
		'chrome' => 'forbidden' !== $view,
		'data'   => $data,
	);
}
