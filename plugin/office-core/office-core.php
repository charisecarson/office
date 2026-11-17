<?php
/**
 * Plugin Name: Office Core
 * Description: Логика онлайн-офиса: таблицы, права, REST API.
 * Version: 0.32.0
 * Requires at least: 6.9
 * Requires PHP: 8.1
 * Author: Charise Carson
 * License: GPL-2.0-or-later
 * Text Domain: office-core
 *
 * @package Office\Core
 */

defined( 'ABSPATH' ) || exit;

define( 'OFFICE_CORE_VERSION', '0.32.0' );
define( 'OFFICE_CORE_DIR', __DIR__ );

require_once __DIR__ . '/includes/access.php';
require_once __DIR__ . '/includes/class-text.php';
require_once __DIR__ . '/includes/class-db.php';
require_once __DIR__ . '/includes/class-sanitizer.php';
require_once __DIR__ . '/includes/class-schema.php';
require_once __DIR__ . '/includes/class-roles.php';
require_once __DIR__ . '/includes/class-hardening.php';
require_once __DIR__ . '/includes/class-login-limiter.php';
require_once __DIR__ . '/includes/class-settings.php';
require_once __DIR__ . '/includes/class-groups.php';
require_once __DIR__ . '/includes/class-projects.php';
require_once __DIR__ . '/includes/class-db-failure.php';
require_once __DIR__ . '/includes/class-nodes.php';
require_once __DIR__ . '/includes/class-card-tags.php';
require_once __DIR__ . '/includes/class-notes.php';
require_once __DIR__ . '/includes/class-checklists.php';
require_once __DIR__ . '/includes/class-files.php';
require_once __DIR__ . '/includes/class-prompts.php';
require_once __DIR__ . '/includes/class-board.php';
require_once __DIR__ . '/includes/class-sections.php';
require_once __DIR__ . '/includes/class-wall.php';
require_once __DIR__ . '/includes/class-search.php';
require_once __DIR__ . '/includes/class-clients.php';
require_once __DIR__ . '/includes/class-comments.php';
require_once __DIR__ . '/includes/class-comment-mail.php';
require_once __DIR__ . '/includes/class-exporter.php';
require_once __DIR__ . '/includes/class-importer.php';
require_once __DIR__ . '/includes/class-plan.php';
require_once __DIR__ . '/includes/class-categories.php';
require_once __DIR__ . '/includes/class-calendar.php';
require_once __DIR__ . '/includes/class-blocks.php';
require_once __DIR__ . '/includes/rest/class-rest-base.php';
require_once __DIR__ . '/includes/rest/class-rest-groups.php';
require_once __DIR__ . '/includes/rest/class-rest-projects.php';
require_once __DIR__ . '/includes/rest/class-rest-nodes.php';
require_once __DIR__ . '/includes/rest/class-rest-settings.php';
require_once __DIR__ . '/includes/rest/class-rest-notes.php';
require_once __DIR__ . '/includes/rest/class-rest-checklists.php';
require_once __DIR__ . '/includes/rest/class-rest-files.php';
require_once __DIR__ . '/includes/rest/class-rest-prompts.php';
require_once __DIR__ . '/includes/rest/class-rest-board.php';
require_once __DIR__ . '/includes/rest/class-rest-clients.php';
require_once __DIR__ . '/includes/rest/class-rest-comments.php';
require_once __DIR__ . '/includes/rest/class-rest-wall.php';
require_once __DIR__ . '/includes/rest/class-rest-search.php';
require_once __DIR__ . '/includes/rest/class-rest-exchange.php';
require_once __DIR__ . '/includes/rest/class-rest-plan.php';
require_once __DIR__ . '/includes/rest/class-rest-categories.php';
require_once __DIR__ . '/includes/rest/class-rest-blocks.php';
require_once __DIR__ . '/includes/class-plugin.php';

register_activation_hook( __FILE__, array( Office\Core\Schema::class, 'upgrade' ) );

Office\Core\Plugin::boot();
