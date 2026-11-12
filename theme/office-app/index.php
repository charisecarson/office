<?php
/**
 * Единственная точка вывода: каркас и экран из office_app_screen().
 *
 * @package Office\App
 */

defined( 'ABSPATH' ) || exit;

$office_screen = office_app_screen();

status_header( $office_screen['status'] );
nocache_headers();

office_view( 'layout-start', $office_screen );
office_view( 'screen-' . $office_screen['view'], $office_screen );
office_view( 'layout-end', $office_screen );
