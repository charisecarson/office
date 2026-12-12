<?php
/**
 * Подключение модулей плагина.
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

/**
 * Точка входа.
 */
final class Plugin {

	/**
	 * Подключает хуки модулей.
	 */
	public static function boot(): void {
		Hardening::register();
		Login_Limiter::register();
		Clients::register();
		Comment_Mail::register();

		add_action( 'plugins_loaded', array( Schema::class, 'maybe_upgrade' ), 5 );
		add_action( 'template_redirect', array( Files::class, 'maybe_serve' ), 1 );
		add_action( 'template_redirect', array( Sandbox::class, 'maybe_serve' ), 1 );
		add_action( 'rest_api_init', array( self::class, 'register_routes' ) );
	}

	/**
	 * Регистрирует маршруты REST.
	 */
	public static function register_routes(): void {
		$controllers = array(
			'groups',
			'projects',
			'nodes',
			'settings',
			'notes',
			'checklists',
			'files',
			'board',
			'clients',
			'comments',
			'wall',
			'search',
			'exchange',
			'plan',
			'categories',
			'blocks',
			'focus',
			'project-types',
			'materials',
			'payments',
			'links',
			'general-list',
			'tools',
			'tool-wall',
		);
		foreach ( $controllers as $slug ) {
			require_once OFFICE_CORE_DIR . '/includes/rest/class-rest-' . $slug . '.php';
		}

		( new Rest\Groups() )->register();
		( new Rest\Projects() )->register();
		( new Rest\Nodes() )->register();
		( new Rest\Settings() )->register();
		( new Rest\Notes() )->register();
		( new Rest\Checklists() )->register();
		( new Rest\Files() )->register();
		( new Rest\Board() )->register();
		( new Rest\Wall() )->register();
		( new Rest\Search() )->register();
		( new Rest\Clients() )->register();
		( new Rest\Comments() )->register();
		( new Rest\Exchange() )->register();
		( new Rest\Plan() )->register();
		( new Rest\Categories() )->register();
		( new Rest\Blocks() )->register();
		( new Rest\Focus() )->register();
		( new Rest\Project_Types() )->register();
		( new Rest\Materials() )->register();
		( new Rest\Payments() )->register();
		( new Rest\Links() )->register();
		( new Rest\General_List() )->register();
		( new Rest\Tools() )->register();
		( new Rest\Tool_Wall() )->register();
	}
}
