<?php
/**
 * Тема office-app: подключение модулей.
 *
 * @package Office\App
 */

defined( 'ABSPATH' ) || exit;

define( 'OFFICE_APP_VERSION', '0.194.0' );
define( 'OFFICE_APP_DIR', __DIR__ );

require_once __DIR__ . '/inc/color-scheme.php';
require_once __DIR__ . '/inc/view.php';
require_once __DIR__ . '/inc/tree.php';
require_once __DIR__ . '/inc/comments.php';
require_once __DIR__ . '/inc/notes.php';
require_once __DIR__ . '/inc/board.php';
require_once __DIR__ . '/inc/wall.php';
require_once __DIR__ . '/inc/search.php';
require_once __DIR__ . '/inc/client.php';
require_once __DIR__ . '/inc/today.php';
require_once __DIR__ . '/inc/home.php';
require_once __DIR__ . '/inc/general-list.php';
require_once __DIR__ . '/inc/project.php';
require_once __DIR__ . '/inc/routes.php';
require_once __DIR__ . '/inc/assets.php';
require_once __DIR__ . '/inc/login.php';
require_once __DIR__ . '/inc/pwa.php';

add_action(
	'after_setup_theme',
	static function (): void {
		add_theme_support( 'title-tag' );
	}
);

add_filter( 'show_admin_bar', '__return_false' );
