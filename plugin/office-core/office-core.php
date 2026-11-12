<?php
/**
 * Plugin Name: Office Core
 * Description: Логика онлайн-офиса: таблицы, права, REST API.
 * Version: 0.2.0
 * Requires at least: 6.9
 * Requires PHP: 8.1
 * Author: Charise Carson
 * License: GPL-2.0-or-later
 * Text Domain: office-core
 *
 * @package Office\Core
 */

defined( 'ABSPATH' ) || exit;

define( 'OFFICE_CORE_VERSION', '0.2.0' );
define( 'OFFICE_CORE_DIR', __DIR__ );

require_once __DIR__ . '/includes/access.php';
require_once __DIR__ . '/includes/class-text.php';
require_once __DIR__ . '/includes/class-schema.php';
require_once __DIR__ . '/includes/class-roles.php';
require_once __DIR__ . '/includes/class-hardening.php';
require_once __DIR__ . '/includes/class-login-limiter.php';
require_once __DIR__ . '/includes/class-settings.php';
require_once __DIR__ . '/includes/class-groups.php';
require_once __DIR__ . '/includes/class-projects.php';
require_once __DIR__ . '/includes/class-db-failure.php';
require_once __DIR__ . '/includes/class-nodes.php';
require_once __DIR__ . '/includes/rest/class-rest-base.php';
require_once __DIR__ . '/includes/rest/class-rest-groups.php';
require_once __DIR__ . '/includes/rest/class-rest-projects.php';
require_once __DIR__ . '/includes/rest/class-rest-nodes.php';
require_once __DIR__ . '/includes/rest/class-rest-settings.php';
require_once __DIR__ . '/includes/class-plugin.php';

register_activation_hook( __FILE__, array( Office\Core\Schema::class, 'upgrade' ) );

Office\Core\Plugin::boot();
