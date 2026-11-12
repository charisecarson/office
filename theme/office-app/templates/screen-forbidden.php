<?php
/**
 * Нет доступа: вошедший пользователь без прав на офис. Без колонки значков и списка проектов.
 *
 * @package Office\App
 */

defined( 'ABSPATH' ) || exit;
?>
<main class="main main--bare" id="main">
	<div class="page">
		<header class="page-head">
			<div class="page-head__title-row">
				<h1 class="page-title">Нет доступа</h1>
			</div>
		</header>
		<section class="group">
			<div class="panel empty">
				<p>У этой учётной записи нет доступа к офису.</p>
				<a class="text-link" href="<?php echo esc_url( wp_logout_url( home_url( '/' ) ) ); ?>">Выйти</a>
			</div>
		</section>
	</div>
</main>
