<?php
/**
 * Маршруты приложения и выбор экрана.
 *
 * @package Office\App
 */

defined( 'ABSPATH' ) || exit;

const OFFICE_APP_ROUTES_VERSION = '7';

/**
 * Правила адресов. Записи и страницы WordPress не используются.
 *
 * @return array<string,string>
 */
function office_app_rules(): array {
	return array(
		'^project/([0-9]+)/(board|wall|files)/?$'            => 'index.php?office_screen=project-$matches[2]&office_id=$matches[1]',
		'^project/([0-9]+)/tool/([a-z][a-z0-9-]{1,39})/?$' => 'index.php?office_screen=project-tool&office_id=$matches[1]&office_tool=$matches[2]',
		'^project/([0-9]+)/?$'                         => 'index.php?office_screen=project&office_id=$matches[1]',
		'^task/([0-9]+)/prompts/?$'                    => 'index.php?office_screen=task-prompts&office_id=$matches[1]',
		'^task/([0-9]+)/?$'                            => 'index.php?office_screen=task&office_id=$matches[1]',
		'^(archive|reference|search|settings|plan|projects|calendar)/?$' => 'index.php?office_screen=$matches[1]',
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
		$vars[] = 'office_tool';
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

	if ( 'task-prompts' === $name ) {
		$screen = office_app_old_prompts_redirect( $id );
		return $screen;
	}

	if ( ! office_can_manage() ) {
		$screen = office_app_client_screen( $name, $id );
		return $screen;
	}

	switch ( $name ) {
		case 'home':
			$screen = office_app_make_screen( 'home', 'Главная', 200, 'home' );
			break;

		case 'projects':
			$screen = office_app_make_screen( 'projects', 'Все проекты', 200, 'projects' );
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

		case 'project-files':
			$screen = office_app_files_screen( $id );
			break;

		case 'project-tool':
			$screen = office_app_tool_screen( $id, (string) get_query_var( 'office_tool' ) );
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

		case 'search':
			$screen = office_app_search_screen();
			break;

		case 'calendar':
			$screen = office_app_make_screen( 'calendar', 'Календарь', 200, 'calendar' );
			break;

		case 'plan':
			// Страницы «План» больше нет (шаг 10.7): её список — «Не распределено», мастер — на календаре.
			wp_safe_redirect( home_url( '/calendar/' ), 301 );
			exit;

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
	office_project_tab_gate( $id, 'tasks' );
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
 * Адрес первой показанной вкладки проекта: «Задачи», «Канбан», «Информация», затем включённые страницы (шаг 46).
 *
 * @param int $project_id Проект.
 */
function office_project_first_tab_url( int $project_id ): string {
	$base   = home_url( '/project/' . $project_id . '/' );
	$hidden = Office\Core\Tools::hidden_tabs( $project_id );
	$urls   = array(
		'tasks' => $base,
		'board' => $base . 'board/',
		'wall'  => $base . 'wall/',
	);
	foreach ( $urls as $key => $url ) {
		if ( ! in_array( $key, $hidden, true ) ) {
			return $url;
		}
	}
	$tools = Office\Core\Tools::enabled( $project_id );
	return $tools ? $base . 'tool/' . $tools[0]['key'] . '/' : $base;
}

/**
 * Скрытая в настройках проекта вкладка ведёт на первую оставшуюся (шаг 46). Данные вкладки не удаляются.
 *
 * @param int    $project_id Проект.
 * @param string $tab        tasks, board или wall.
 */
function office_project_tab_gate( int $project_id, string $tab ): void {
	if ( in_array( $tab, Office\Core\Tools::hidden_tabs( $project_id ), true ) ) {
		wp_safe_redirect( office_project_first_tab_url( $project_id ) );
		exit;
	}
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
	office_project_tab_gate( $id, 'board' );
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
	office_project_tab_gate( $id, 'wall' );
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
 * Вкладка «Файлы» проекта (шаг К1): все файлы проекта списком. Выключенная в настройках — как другие скрытые вкладки: уход на первую
 * показанную. Архивный проект — экран «в архиве».
 *
 * @param int $id Проект.
 * @return array<string,mixed>
 */
function office_app_files_screen( int $id ): array {
	$project = Office\Core\Projects::get( $id );
	if ( ! $project || ! office_can_read_project( get_current_user_id(), $id ) ) {
		return office_app_make_screen( '404', 'Страница не найдена', 404 );
	}
	if ( $project['archived'] ) {
		return office_app_make_screen( 'gone', $project['title'], 404, 'projects', array( 'kind' => 'Проект' ) );
	}
	if ( empty( $project['tabs']['files'] ) ) {
		wp_safe_redirect( office_project_first_tab_url( $id ) );
		exit;
	}
	unset( $project['directions'] );
	return office_app_make_screen(
		'project-files',
		'Файлы: ' . $project['title'],
		200,
		'projects',
		array(
			'project' => $project,
			'files'   => Office\Core\Files::for_project( $id ),
		)
	);
}

/**
 * Страница-инструмент проекта. Страница не из реестра или выключенная в проекте — 404, архивный проект — экран «в архиве».
 *
 * @param int    $id  Проект.
 * @param string $key Страница.
 * @return array<string,mixed>
 */
function office_app_tool_screen( int $id, string $key ): array {
	$project = Office\Core\Projects::get( $id );
	if ( ! $project || ! office_can_read_project( get_current_user_id(), $id ) ) {
		return office_app_make_screen( '404', 'Страница не найдена', 404 );
	}
	if ( $project['archived'] ) {
		return office_app_make_screen( 'gone', $project['title'], 404, 'projects', array( 'kind' => 'Проект' ) );
	}
	$inst = Office\Core\Tools::instance( $id, $key );
	$type = Office\Core\Tools::type_of( $key );
	if ( ! $inst || ! $type || ! is_readable( OFFICE_APP_DIR . '/templates/tools/' . $type . '.php' ) ) {
		return office_app_make_screen( '404', 'Страница не найдена', 404 );
	}
	unset( $project['directions'] );
	$tab_title = Office\Core\Tools::tab_titles( $id )[ $key ] ?? $inst['page']->title();
	return office_app_make_screen(
		'tool',
		$tab_title . ': ' . $project['title'],
		200,
		'projects',
		array(
			'project'   => $project,
			'tool'      => $key,
			'tool_type' => $type,
			'title'     => $tab_title,
			'values'    => Office\Core\Tools::values( $inst ),
		)
	);
}

/**
 * Меню задач в крошках: активные задачи всех направлений проекта, по группам-направлениям (архивные не показываются).
 *
 * @param int                            $project_id Проект.
 * @param array<int,array<string,mixed>> $map        Узлы проекта.
 * @return list<array{title:string,items:list<array<string,mixed>>}>
 */
function office_app_task_menu( int $project_id, array $map ): array {
	$dirs   = Office\Core\Nodes::active_children( $project_id, $map );
	$hidden = Office\Core\Nodes::implicit_id( $dirs ) > 0;
	$groups = array();
	foreach ( $dirs as $dir ) {
		$items = array_map(
			static fn( $t ) => $t + array( 'dot' => $t['status'] ),
			Office\Core\Nodes::active_children( (int) $dir['id'], $map )
		);
		if ( $items ) {
			$groups[] = array(
				'title' => $hidden ? '' : (string) $dir['title'],
				'items' => $items,
			);
		}
	}
	return $groups;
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
			'path'       => array_map( array( Office\Core\Nodes::class, 'shape' ), Office\Core\Nodes::path( $id, $map ) ),
			'children'   => Office\Core\Nodes::branch( $id ),
			'task_menu'  => office_app_task_menu( $row['project_id'], $map ),
			'notes'      => Office\Core\Notes::for_node( $id ),
			'checklists' => Office\Core\Checklists::for_node( $id ),
			'plan'       => Office\Core\Blocks::for_node( get_current_user_id(), $id ),
			'fact'       => Office\Core\Focus::for_node( get_current_user_id(), $id ),
			'links'      => office_can_manage() ? Office\Core\Links::for_node( $id ) : array(),
		)
	);
}

/**
 * Старый адрес доски промтов (доски больше нет): уводит на задачу, а если задачи нет — на экран 404.
 *
 * @param int $id Узел.
 * @return array<string,mixed>
 */
function office_app_old_prompts_redirect( int $id ): array {
	$row = Office\Core\Nodes::row( $id );
	if ( ! $row || $row['depth'] < 2 || ! office_can_read_node( get_current_user_id(), $row ) ) {
		return office_app_make_screen( '404', 'Страница не найдена', 404 );
	}
	wp_safe_redirect( Office\Core\Nodes::url( $row ), 301 );
	exit;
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
