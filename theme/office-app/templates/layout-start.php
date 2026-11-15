<?php
/**
 * Начало страницы: head, иконки, колонка значков, панель проектов.
 *
 * @package Office\App
 *
 * @var array<string,mixed> $args Экран.
 */

defined( 'ABSPATH' ) || exit;
?>
<!DOCTYPE html>
<html <?php language_attributes(); ?>>
<head>
<meta charset="<?php bloginfo( 'charset' ); ?>">
<meta name="viewport" content="width=device-width, initial-scale=1">
<?php wp_head(); ?>
</head>
<body <?php body_class(); ?>>
<?php wp_body_open(); ?>
<script type="application/json" id="office-config"><?php echo office_app_config(); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- JSON с JSON_HEX_TAG. ?></script>
<?php office_view( 'parts/icons' ); ?>

<div class="shell" data-screen="<?php echo esc_attr( $args['view'] ); ?>"<?php echo 'board' === $args['view'] || ( 'wall' === $args['view'] && 'wall' === ( $args['data']['scope'] ?? '' ) ) ? ' data-side="open"' : ''; ?>>
<?php
if ( $args['chrome'] ) {
	office_view( 'parts/rail', $args );
	office_view( 'parts/nav-panel', $args );
}
