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
		add_action( 'rest_api_init', array( self::class, 'register_routes' ) );
	}

	/**
	 * Регистрирует маршруты REST.
	 */
	public static function register_routes(): void {
		( new Rest\Groups() )->register();
		( new Rest\Projects() )->register();
		( new Rest\Nodes() )->register();
		( new Rest\Settings() )->register();
		( new Rest\Notes() )->register();
		( new Rest\Checklists() )->register();
		( new Rest\Files() )->register();
		( new Rest\Prompts() )->register();
		( new Rest\Board() )->register();
		( new Rest\Wall() )->register();
		( new Rest\Search() )->register();
		( new Rest\Clients() )->register();
		( new Rest\Comments() )->register();
		( new Rest\Exchange() )->register();
		( new Rest\Plan() )->register();
		( new Rest\Categories() )->register();
		( new Rest\Blocks() )->register();
	}
}
